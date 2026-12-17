import { createHash, createHmac } from "node:crypto"
import { SITE_URL } from "@/lib/site"
import {
  LYFT_PANEL_URL,
  SUPPLY_QUERY,
  WEBSITE_GRAPHQL_URL,
  isLyftEbikeEnabled,
  lyftPanelRequest,
  summariseLyftPanel,
  websiteSupplyRequest,
  type LyftPanelSummary,
} from "@/lib/tfl/santander-ebikes"

export { summariseLyftPanel }

/** In-code kill switch: set to false to stop the watcher making any request. */
export const LYFT_EBIKE_WATCH_ENABLED = true

/** Watcher kill switch: the in-code flag, and the LYFT_EBIKE_DISABLED environment variable. */
export const isLyftEbikeWatchEnabled = (
  env: Readonly<Record<string, string | undefined>> = process.env
): boolean => LYFT_EBIKE_WATCH_ENABLED && isLyftEbikeEnabled(env)

/** The Board query plus rideableId, so the watcher notices if the website starts returning bike ids. */
const WATCH_SUPPLY_QUERY = SUPPLY_QUERY.replace(
  "ebikes { batteryStatus",
  "ebikes { rideableId rideableName batteryStatus"
)

/** Three busy docks checked every 6 hours (Broadcasting House, Argyle Street, Nesham Street). */
export const LYFT_EBIKE_WATCH_DOCKS = ["6", "14", "46"] as const

const TIMEOUT_MS = 8_000
const WEBHOOK_TIMEOUT_MS = 5_000

export type LyftEbikeState = "ok" | "changed" | "degraded" | "broken"

export type LyftEbikeProblem = {
  code:
    | "lyft-http"
    | "lyft-parse"
    | "count-mismatch"
    | "website-down"
    | "website-battery-missing"
    | "website-ids-appeared"
  state: Exclude<LyftEbikeState, "ok">
  stationId: string | null
  detail: string
}

export type LyftEbikeDockReport = {
  stationId: string
  name: string | null
  websiteEBikes: number | null
  lyftEBikes: number | null
  sample: { id: string; rangeMiles: number | null }[]
}

export type LyftEbikeWatchResult = {
  state: LyftEbikeState
  observedAt: string
  problems: LyftEbikeProblem[]
  docks: LyftEbikeDockReport[]
  requests: number
}

type WebsiteStation = {
  stationId: string
  name: string | null
  eBikes: number
  listed: number
  withBattery: number
  withIds: number
}

const parseSupply = (json: unknown): Map<string, WebsiteStation> | null => {
  const stations = (json as { data?: { supply?: { stations?: unknown } } })
    ?.data?.supply?.stations
  if (!Array.isArray(stations)) return null
  const map = new Map<string, WebsiteStation>()
  for (const raw of stations as Record<string, unknown>[]) {
    if (typeof raw?.stationId !== "string") continue
    const list = Array.isArray(raw.ebikes)
      ? (raw.ebikes as Record<string, unknown>[])
      : []
    map.set(raw.stationId, {
      stationId: raw.stationId,
      name: typeof raw.stationName === "string" ? raw.stationName : null,
      eBikes:
        typeof raw.ebikesAvailable === "number"
          ? raw.ebikesAvailable
          : list.length,
      listed: list.length,
      withBattery: list.filter(
        (b) =>
          typeof (b?.batteryStatus as { percent?: unknown } | null)?.percent ===
          "number"
      ).length,
      withIds: list.filter(
        (b) => b?.rideableId != null || b?.rideableName != null
      ).length,
    })
  }
  return map
}

const RANK: Record<LyftEbikeState, number> = {
  ok: 0,
  changed: 1,
  degraded: 2,
  broken: 3,
}

/**
 * Checks the unofficial Lyft dock panel against the public Santander Cycles
 * website on a few docks: one website request plus one Lyft request per dock,
 * all anonymous. Never throws.
 */
export const runLyftEbikeWatch = async (
  options: {
    fetchImpl?: typeof fetch
    docks?: readonly string[]
    now?: Date
    timeoutMs?: number
  } = {}
): Promise<LyftEbikeWatchResult> => {
  const fetchImpl = options.fetchImpl ?? fetch
  const docks = options.docks ?? LYFT_EBIKE_WATCH_DOCKS
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS
  const observedAt = (options.now ?? new Date()).toISOString()
  const problems: LyftEbikeProblem[] = []
  let requests = 0

  let website: Map<string, WebsiteStation> | null = null
  try {
    requests += 1
    const response = await fetchImpl(WEBSITE_GRAPHQL_URL, {
      ...websiteSupplyRequest(WATCH_SUPPLY_QUERY),
      signal: AbortSignal.timeout(timeoutMs),
    })
    website = response.ok ? parseSupply(await response.json()) : null
    if (!website)
      problems.push({
        code: "website-down",
        state: "degraded",
        stationId: null,
        detail: response.ok
          ? "Website supply reply not recognised."
          : `Website returned HTTP ${response.status}.`,
      })
  } catch {
    problems.push({
      code: "website-down",
      state: "degraded",
      stationId: null,
      detail: "Website request failed or timed out.",
    })
  }

  const reports: LyftEbikeDockReport[] = []
  for (const stationId of docks) {
    const site = website?.get(stationId) ?? null
    if (site && site.withBattery < site.listed) {
      problems.push({
        code: "website-battery-missing",
        state: "degraded",
        stationId,
        detail: `Website gave battery for ${site.withBattery} of ${site.listed} e-bikes.`,
      })
    }
    if (site && site.withIds > 0) {
      problems.push({
        code: "website-ids-appeared",
        state: "changed",
        stationId,
        detail:
          "Website now returns e-bike ids; it could replace the Lyft source.",
      })
    }

    let panel: LyftPanelSummary | null = null
    try {
      requests += 1
      const response = await fetchImpl(LYFT_PANEL_URL, {
        ...lyftPanelRequest(stationId),
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!response.ok) {
        problems.push({
          code: "lyft-http",
          state: "broken",
          stationId,
          detail: `Lyft returned HTTP ${response.status}.`,
        })
      } else {
        panel = summariseLyftPanel(new Uint8Array(await response.arrayBuffer()))
        const bad = !panel
          ? "Reply is not a readable dock panel."
          : panel.bikes.some((b) => b.rangeMiles === null)
            ? "An e-bike has no readable range."
            : panel.hasList && (!panel.hasLabels || panel.bikes.length === 0)
              ? "E-bike list lost its Bike ID / Est. Range rows."
              : !panel.hasList && (site?.eBikes ?? 0) > 1
                ? "E-bike list component is missing."
                : null
        if (bad) {
          problems.push({
            code: "lyft-parse",
            state: "broken",
            stationId,
            detail: bad,
          })
          panel = null
        }
      }
    } catch {
      problems.push({
        code: "lyft-http",
        state: "broken",
        stationId,
        detail: "Lyft request failed or timed out.",
      })
    }

    if (panel && site && Math.abs(panel.bikes.length - site.eBikes) > 1) {
      problems.push({
        code: "count-mismatch",
        state: "degraded",
        stationId,
        detail: `Lyft lists ${panel.bikes.length} e-bikes, website says ${site.eBikes}.`,
      })
    }
    reports.push({
      stationId,
      name: panel?.name ?? site?.name ?? null,
      websiteEBikes: site?.eBikes ?? null,
      lyftEBikes: panel ? panel.bikes.length : null,
      sample: panel
        ? panel.bikes.slice(0, 3).map((b) => ({
            id: b.id,
            rangeMiles:
              b.rangeMiles === null ? null : Math.round(b.rangeMiles * 10) / 10,
          }))
        : [],
    })
  }

  const state = problems.reduce<LyftEbikeState>(
    (worst, p) => (RANK[p.state] > RANK[worst] ? p.state : worst),
    "ok"
  )
  return { state, observedAt, problems, docks: reports, requests }
}

export type LyftEbikeWebhookPayload = {
  event: "observatory.change"
  observationId: string
  observedAt: string
  alerted: false
  items: {
    kind: "lyft-ebike"
    state: Exclude<LyftEbikeState, "ok">
    summary: string
    details: string[]
    problems: LyftEbikeProblem[]
    docks: LyftEbikeDockReport[]
  }[]
  observatoryUrl: string
}

/** Builds the webhook body, or null when every check passed. */
export const buildLyftEbikeWebhookPayload = (
  result: LyftEbikeWatchResult,
  siteUrl: string = SITE_URL
): LyftEbikeWebhookPayload | null => {
  if (result.state === "ok") return null
  const slot =
    result.observedAt.slice(0, 11) +
    String(Math.floor(Number(result.observedAt.slice(11, 13)) / 6))
  const codes = result.problems
    .map((p) => p.code + ":" + (p.stationId ?? "-"))
    .sort()
  return {
    event: "observatory.change",
    observationId:
      "lyft_" +
      createHash("sha256")
        .update(slot + "\n" + result.state + "\n" + codes.join("\n"))
        .digest("hex")
        .slice(0, 32),
    observedAt: result.observedAt,
    alerted: false,
    items: [
      {
        kind: "lyft-ebike",
        state: result.state,
        summary: `Santander e-bike sources ${result.state}: ${result.problems.length} problem(s) on ${result.docks.length} docks.`,
        details: result.problems.map(
          (p) => (p.stationId ? `Dock ${p.stationId}: ` : "") + p.detail
        ),
        problems: result.problems,
        docks: result.docks,
      },
    ],
    observatoryUrl: siteUrl + "/observatory",
  }
}

const sent = new Set<string>()

/**
 * POSTs a non-ok watch result to OBSERVATORY_WEBHOOK_URL, signed with
 * OBSERVATORY_WEBHOOK_SECRET as X-Hub-Signature-256. Silent when everything
 * passed or the variables are unset. One retry on network error or 5xx. Never throws.
 */
export const sendLyftEbikeWebhook = async (
  result: LyftEbikeWatchResult,
  options: {
    env?: Readonly<Record<string, string | undefined>>
    fetchImpl?: typeof fetch
    retryDelayMs?: number
  } = {}
): Promise<"unconfigured" | "ok" | "duplicate" | "sent" | "failed"> => {
  try {
    const env = options.env ?? process.env
    const url = env.OBSERVATORY_WEBHOOK_URL?.trim()
    const secret = env.OBSERVATORY_WEBHOOK_SECRET
    if (!url || !secret || !/^https?:\/\//.test(url)) return "unconfigured"
    const payload = buildLyftEbikeWebhookPayload(result)
    if (!payload) return "ok"
    if (sent.has(payload.observationId)) return "duplicate"
    sent.add(payload.observationId)
    const body = JSON.stringify(payload)
    const headers = {
      "content-type": "application/json",
      "user-agent": "tfl-components-observatory",
      "x-observatory-event": payload.event,
      "idempotency-key": payload.observationId,
      "x-hub-signature-256":
        "sha256=" + createHmac("sha256", secret).update(body).digest("hex"),
    }
    const fetchImpl = options.fetchImpl ?? fetch
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (attempt > 0)
        await new Promise((resolve) =>
          setTimeout(resolve, options.retryDelayMs ?? 500)
        )
      try {
        const response = await fetchImpl(url, {
          method: "POST",
          headers,
          body,
          signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
        })
        if (response.ok) return "sent"
        if (response.status < 500) break
      } catch {}
    }
    sent.delete(payload.observationId)
    console.warn("[lyft-ebike] webhook delivery failed")
    return "failed"
  } catch {
    console.warn("[lyft-ebike] webhook delivery failed")
    return "failed"
  }
}
