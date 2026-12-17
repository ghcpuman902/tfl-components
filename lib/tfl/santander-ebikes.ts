/**
 * Santander Cycles e-bike battery and range for cycle docks.
 *
 * Bike numbers and estimated range come from the Santander Cycles app's
 * private Lyft backend: unofficial, liable to break, used at our own risk.
 * Battery percent comes from the public Santander Cycles website. Both are
 * called from the server only (neither sends CORS headers), and each dock is
 * cached in this instance's memory for 60 seconds, so it costs no Vercel
 * Runtime Cache writes.
 */

/** In-code kill switch for Lyft e-bike data on the Board. False skips every upstream call. */
export const LYFT_EBIKE_ENABLED = true

const TRUTHY = /^(1|true|yes|on)$/i

/**
 * True unless the in-code switch is off or the LYFT_EBIKE_DISABLED
 * environment variable is set to 1, true, yes or on. Read on every request,
 * so it can be turned off without a code change.
 */
export const isLyftEbikeEnabled = (
  env: Readonly<Record<string, string | undefined>> = process.env
): boolean =>
  LYFT_EBIKE_ENABLED && !TRUTHY.test(env.LYFT_EBIKE_DISABLED?.trim() ?? "")

/** Dock number from "BikePoints_46": 1 to 6 digits, no leading zero. Otherwise null. */
export const stationIdOf = (bikePointId: string): string | null =>
  /^BikePoints_([1-9][0-9]{0,5})$/.exec(bikePointId)?.[1] ?? null

export const LYFT_PANEL_URL =
  "https://london.lyftbikes.com/v1/lbsbff/polaris/panel/pre-ride"
export const WEBSITE_GRAPHQL_URL =
  "https://santandercycles.tfl.gov.uk/bikesharefe-gql"
export const LYFT_USER_AGENT = "com.lyft.ios.londonapp:iOS:17.0:1.0"
export const SUPPLY_QUERY =
  "query GetSupply($input: SupplyInput){ supply(input:$input){ stations { stationId stationName ebikesAvailable ebikes { batteryStatus { percent distanceRemaining { value unit } } } } } }"
export const LOW_RANGE_MILES = 5
const KM_PER_MILE = 1.609344
const TIMEOUT_MS = 6_000
const CACHE_MS = 60_000
/** Pause after a generic Lyft failure. */
const LYFT_PAUSE_MS = 60_000
/** Longer pause after Lyft answers 403 or 429. */
const LYFT_BLOCKED_PAUSE_MS = 15 * 60_000
/** At most this many Lyft calls per minute per server instance, whatever the callers ask. */
export const LYFT_MAX_CALLS_PER_MINUTE = 30
const MAX_CACHED_DOCKS = 1_000
const CONCURRENCY = 4

/** Request init for one anonymous Lyft dock panel. */
export const lyftPanelRequest = (stationId: string): RequestInit => ({
  method: "POST",
  headers: {
    "content-type": "application/json",
    accept: "application/x-protobuf,application/json",
    "user-agent": LYFT_USER_AGENT,
  },
  body: JSON.stringify({
    device_id: stationId,
    device_type: 1,
    panel_request: { server_actions: {} },
  }),
})

/** Request init for the website's network-wide supply query. */
export const websiteSupplyRequest = (
  query: string = SUPPLY_QUERY
): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json", accept: "application/json" },
  body: JSON.stringify({
    query,
    variables: { input: { regionCode: "LON", rideablePageLimit: 1000 } },
  }),
})

export type LyftPanelSummary = {
  name: string | null
  bikes: { id: string; rangeMiles: number | null }[]
  /** E-bike count shown in the panel's availability row, or null if not found. */
  eBikesAvailable: number | null
  hasList: boolean
  hasLabels: boolean
}

type Node = { str?: string; children?: Node[] }
const utf8 = new TextDecoder("utf-8", { fatal: true })

const printable = (text: string) => {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x20 || code === 0x7f) return false
  }
  return true
}

const varint = (buf: Uint8Array, pos: number): [number, number] | null => {
  let value = 0
  let scale = 1
  for (let i = 0; i < 10 && pos < buf.length; i++) {
    const byte = buf[pos++] ?? 0
    value += (byte & 0x7f) * scale
    if (byte < 0x80) return [value, pos]
    scale *= 128
  }
  return null
}

const decode = (buf: Uint8Array, depth: number): Node[] | null => {
  if (depth > 40) return null
  const nodes: Node[] = []
  let pos = 0
  while (pos < buf.length) {
    const tag = varint(buf, pos)
    if (!tag || tag[0] < 8) return null
    pos = tag[1]
    const wire = tag[0] % 8
    if (wire === 0) {
      const v = varint(buf, pos)
      if (!v) return null
      pos = v[1]
    } else if (wire === 1 || wire === 5) {
      pos += wire === 1 ? 8 : 4
      if (pos > buf.length) return null
    } else if (wire === 2) {
      const len = varint(buf, pos)
      if (!len || len[1] + len[0] > buf.length) return null
      const sub = buf.subarray(len[1], len[1] + len[0])
      pos = len[1] + len[0]
      const node: Node = {}
      try {
        const text = utf8.decode(sub)
        if (text && printable(text)) node.str = text
      } catch {}
      const children = sub.length > 0 ? decode(sub, depth + 1) : null
      if (children && children.length > 0) node.children = children
      if (node.str !== undefined || node.children) nodes.push(node)
    } else return null
  }
  return nodes
}

const strings = (nodes: Node[], out: string[] = []): string[] => {
  for (const node of nodes) {
    if (node.str !== undefined) out.push(node.str)
    if (node.children) strings(node.children, out)
  }
  return out
}

const blocks = (nodes: Node[], prefix: string, out: Node[][] = []) => {
  for (const node of nodes) {
    if (!node.children) continue
    const own = node.children.some((c) => c.str?.startsWith(prefix))
    const body = node.children.some(
      (c) => c.children && !c.str?.startsWith(prefix)
    )
    if (own && body) out.push(node.children)
    blocks(node.children, prefix, out)
  }
  return out
}

const LABEL = /^(?:Polaris\w*Component_|spacer_|divider_|stack_layout)/
const RANGE = /^(\d+(?:\.\d+)?)\s*(km|kilometers|kilometres|mi|miles)$/i

/** Reads a Lyft dock panel without a schema. Returns null when it is not a readable panel. */
export const summariseLyftPanel = (
  bytes: Uint8Array
): LyftPanelSummary | null => {
  try {
    const root = decode(bytes, 0)
    if (!root || root.length === 0) return null
    let name: string | null = null
    for (const block of blocks(root, "PolarisStationNameComponent")) {
      name = strings(block).find((s) => s.trim() && !LABEL.test(s)) ?? null
      if (name) break
    }
    let eBikesAvailable: number | null = null
    for (const block of blocks(root, "PolarisStationAvailabilityComponent")) {
      const texts = strings(block).filter((t) => t.trim() && !LABEL.test(t))
      const at = texts.findIndex((t) => /^e-?bikes?$/i.test(t.trim()))
      for (let i = at - 1; at > 0 && i >= 0; i--) {
        const text = texts[i]?.trim() ?? ""
        if (/^\d+$/.test(text)) {
          eBikesAvailable = Number(text)
          break
        }
      }
      if (eBikesAvailable !== null) break
    }
    const lists = blocks(root, "PolarisEbikeListComponent")
    const bikes: { id: string; rangeMiles: number | null }[] = []
    let hasLabels = false
    for (const block of lists) {
      const texts = strings(block).map((s) => s.trim())
      hasLabels ||= texts.includes("Bike ID") && texts.includes("Est. Range")
      for (const text of texts) {
        const last = bikes[bikes.length - 1]
        if (/^\d{4,6}$/.test(text)) {
          if (!bikes.some((b) => b.id === text))
            bikes.push({ id: text, rangeMiles: null })
          continue
        }
        const range = RANGE.exec(text)
        if (range && last && last.rangeMiles === null) {
          const value = Number(range[1])
          last.rangeMiles = /^k/i.test(range[2] ?? "")
            ? value / KM_PER_MILE
            : value
        }
      }
    }
    if (name === null && lists.length === 0) return null
    return {
      name,
      bikes,
      eBikesAvailable,
      hasList: lists.length > 0,
      hasLabels,
    }
  } catch {
    return null
  }
}

export type DockEBike = {
  /** Number printed on the bike; null when only the website answered. */
  id: string | null
  rangeMiles: number | null
  batteryPercent: number | null
  /** Range under LOW_RANGE_MILES. */
  low: boolean
}

export type DockEBikes = {
  bikePointId: string
  /** lyft: numbers and range. website: battery and range, no numbers. counts: nothing extra; use the dock's counts. */
  source: "lyft" | "website" | "counts"
  /** Best range first. Empty for counts. */
  eBikes: DockEBike[]
  fetchedAt: number
}

const eBike = (
  id: string | null,
  miles: number | null,
  percent: number | null
): DockEBike => ({
  id,
  rangeMiles:
    miles === null || !Number.isFinite(miles)
      ? null
      : Math.round(miles * 10) / 10,
  batteryPercent:
    percent === null || !Number.isFinite(percent)
      ? null
      : Math.max(0, Math.min(100, Math.round(percent))),
  low: miles !== null && Number.isFinite(miles) && miles < LOW_RANGE_MILES,
})

const byRange = (a: DockEBike, b: DockEBike) =>
  (b.rangeMiles ?? -1) - (a.rangeMiles ?? -1)

export type WebsiteDock = { eBikes: DockEBike[]; available: number }

/** Website battery data per dock number, or null when the reply is not recognised. */
export const parseWebsiteEBikes = (
  json: unknown
): Map<string, WebsiteDock> | null => {
  const stations = (json as { data?: { supply?: { stations?: unknown } } })
    ?.data?.supply?.stations
  if (!Array.isArray(stations)) return null
  const map = new Map<string, WebsiteDock>()
  for (const raw of stations as Record<string, unknown>[]) {
    if (typeof raw?.stationId !== "string") continue
    const list = Array.isArray(raw.ebikes)
      ? (raw.ebikes as Record<string, unknown>[])
      : []
    const eBikes = list
      .map((b) => {
        const status = (b?.batteryStatus ?? {}) as {
          percent?: unknown
          distanceRemaining?: { value?: unknown; unit?: unknown }
        }
        const value =
          typeof status.distanceRemaining?.value === "number"
            ? status.distanceRemaining.value
            : null
        const km = String(status.distanceRemaining?.unit ?? "miles")
          .toLowerCase()
          .startsWith("k")
        return eBike(
          null,
          value === null ? null : km ? value / KM_PER_MILE : value,
          typeof status.percent === "number" ? status.percent : null
        )
      })
      .sort(byRange)
    map.set(raw.stationId, {
      eBikes,
      available:
        typeof raw.ebikesAvailable === "number"
          ? raw.ebikesAvailable
          : eBikes.length,
    })
  }
  return map
}

type Fetcher = typeof fetch
type Cached<T> = { expiresAt: number; value: Promise<T> }

const dockCache = new Map<string, Cached<DockEBikes>>()
let websiteCache: Cached<Map<string, WebsiteDock> | null> | null = null
let lyftPausedUntil = 0
let lyftCalls: number[] = []

/** Clears the in-memory caches. Tests only. */
export const resetDockEBikesCache = () => {
  dockCache.clear()
  websiteCache = null
  lyftPausedUntil = 0
  lyftCalls = []
}

/** Takes one slot in this instance's Lyft budget for the last minute, or says it is full. */
const takeLyftSlot = (now: number): boolean => {
  lyftCalls = lyftCalls.filter((at) => at > now - 60_000)
  if (lyftCalls.length >= LYFT_MAX_CALLS_PER_MINUTE) return false
  lyftCalls.push(now)
  return true
}

type LyftOutcome =
  { ok: true; bikes: DockEBike[] } | { ok: false; blocked: boolean }

const fetchLyft = async (
  stationId: string,
  fetchImpl: Fetcher
): Promise<LyftOutcome> => {
  try {
    const response = await fetchImpl(LYFT_PANEL_URL, {
      ...lyftPanelRequest(stationId),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) {
      return {
        ok: false,
        blocked: response.status === 403 || response.status === 429,
      }
    }
    const panel = summariseLyftPanel(
      new Uint8Array(await response.arrayBuffer())
    )
    const unreadable =
      !panel ||
      panel.bikes.some((b) => b.rangeMiles === null) ||
      (panel.hasList && (!panel.hasLabels || panel.bikes.length === 0)) ||
      // The panel says there are e-bikes but lists none: the layout changed.
      (panel.eBikesAvailable !== null &&
        panel.eBikesAvailable > 0 &&
        panel.bikes.length === 0) ||
      (!panel.hasList && panel.eBikesAvailable !== 0)
    if (unreadable) return { ok: false, blocked: false }
    return {
      ok: true,
      bikes: panel.bikes
        .map((b) => eBike(b.id, b.rangeMiles, null))
        .sort(byRange),
    }
  } catch {
    return { ok: false, blocked: false }
  }
}

const websiteEBikes = (
  fetchImpl: Fetcher,
  now: number
): Promise<Map<string, WebsiteDock> | null> => {
  if (websiteCache && websiteCache.expiresAt > now) return websiteCache.value
  const value = (async () => {
    try {
      const response = await fetchImpl(WEBSITE_GRAPHQL_URL, {
        ...websiteSupplyRequest(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      return response.ok ? parseWebsiteEBikes(await response.json()) : null
    } catch {
      return null
    }
  })()
  websiteCache = { expiresAt: now + CACHE_MS, value }
  return value
}

const loadDock = async (
  bikePointId: string,
  stationId: string,
  fetchImpl: Fetcher,
  now: number
): Promise<DockEBikes> => {
  const done = (source: DockEBikes["source"], eBikes: DockEBike[]) => ({
    bikePointId,
    source,
    eBikes,
    fetchedAt: Date.now(),
  })
  // The website list says which docks exist and have e-bikes, so Lyft is only
  // asked about real docks with e-bikes. If it is unreachable, Lyft is skipped.
  const site = (await websiteEBikes(fetchImpl, now))?.get(stationId)
  if (!site) return done("counts", [])
  if (site.available > 0 && lyftPausedUntil <= now && takeLyftSlot(now)) {
    const outcome = await fetchLyft(stationId, fetchImpl)
    if (outcome.ok) return done("lyft", outcome.bikes)
    lyftPausedUntil =
      now + (outcome.blocked ? LYFT_BLOCKED_PAUSE_MS : LYFT_PAUSE_MS)
  }
  return done("website", site.eBikes)
}

const prune = (now: number) => {
  if (dockCache.size < MAX_CACHED_DOCKS) return
  for (const [key, entry] of dockCache)
    if (entry.expiresAt <= now) dockCache.delete(key)
  while (dockCache.size >= MAX_CACHED_DOCKS) {
    const oldest = dockCache.keys().next().value
    if (oldest === undefined) break
    dockCache.delete(oldest)
  }
}

/**
 * E-bike battery and range for the given BikePoint ids. Lyft first, then the
 * website, then counts only. Each dock is fetched at most once a minute per
 * server instance, and concurrent callers share one request. Never throws.
 */
export const getDockEBikes = async (
  bikePointIds: readonly string[],
  options: { fetchImpl?: Fetcher; now?: number; enabled?: boolean } = {}
): Promise<DockEBikes[]> => {
  const now = options.now ?? Date.now()
  const enabled = options.enabled ?? isLyftEbikeEnabled()
  const fetchImpl = options.fetchImpl ?? fetch
  const results: DockEBikes[] = new Array(bikePointIds.length)
  let next = 0
  const worker = async () => {
    while (next < bikePointIds.length) {
      const index = next++
      const bikePointId = bikePointIds[index] ?? ""
      const stationId = stationIdOf(bikePointId)
      if (!enabled || !stationId) {
        results[index] = {
          bikePointId,
          source: "counts",
          eBikes: [],
          fetchedAt: now,
        }
        continue
      }
      const cached = dockCache.get(stationId)
      let entry: Cached<DockEBikes>
      if (cached && cached.expiresAt > now) entry = cached
      else {
        prune(now)
        entry = {
          expiresAt: now + CACHE_MS,
          value: loadDock(bikePointId, stationId, fetchImpl, now).catch(() => ({
            bikePointId,
            source: "counts" as const,
            eBikes: [],
            fetchedAt: Date.now(),
          })),
        }
        dockCache.set(stationId, entry)
      }
      results[index] = await entry.value
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, bikePointIds.length) }, worker)
  )
  return results
}
