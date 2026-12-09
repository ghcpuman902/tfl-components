/**
 * Stable hash-fragment state for `/board/view`, plus a small query for OG.
 * Invalid params fall back safely — never throw.
 * The TfL key lives in the hash only (never query) so it is not sent to our origin.
 * `stop` / `stopName` are also mirrored into the query so crawlers and
 * `generateMetadata` can title the share card — a hash never reaches the server.
 *
 * Setting definitions live in `board-settings.ts`. This module is the codec:
 * parse / serialize / omit defaults. Unknown params are ignored (forward-compatible).
 */

import {
  BOARD_SETTINGS,
  parseArrivalsLines,
  parseGlancePriority,
  parseArrivalsRows,
  parseBehaviour,
  parseBooleanFlag,
  parseCycleSurface,
  parseDwellSeconds,
  parseLegacyLayoutAsView,
  parseOptionalString,
  parseRowsItem,
  parseStatusOverview,
  parseStatusList,
  parseStatusSurface,
  parseView,
  serializeArrivalsLines,
  serializeGlancePriority,
  type GlancePriorityItem,
  serializeArrivalsRows,
  type BoardBehaviour,
  type BoardCycleSurface,
  type BoardSettingId,
  type BoardStatusOverview,
  type BoardStatusList,
  type BoardStatusSurface,
  type BoardView,
} from "@/lib/tfl/board-settings"
import {
  busStopRoutesFromBoardWide,
  parseBusStopIds,
  parseBusStopRoutes,
  serializeBusStopIds,
  serializeBusStopRoutes,
} from "@/lib/tfl/board-bus-stops"
import type { StopRoutes } from "@/lib/tfl/customise-selection"
import type { BoardStationNamesIndex } from "@/lib/tfl/board-station-names"
import {
  isDefaultBoardSlots,
  parseBoardPanels,
  parseDockIdList,
  parseRouteIdList,
  serializeBoardPanels,
  serializeDockIdList,
  type BoardPanelKind,
} from "@/lib/tfl/board-panels"

export const BOARD_PATH = "/board"
export const BOARD_VIEW_PATH = "/board/view"

export type {
  BoardBehaviour,
  BoardCycleSurface,
  BoardStatusOverview,
  BoardStatusSurface,
  BoardView,
}
export type { BoardPanelKind }

/** Board-wide `b.routes` in older links: read as each stop's list, never written. */
const LEGACY_BUS_ROUTES_PARAM = "b.routes"

export type BoardArrivalsConfig = {
  /** Stations after the first (`stop`), in the order they were chosen. */
  moreStops?: readonly string[]
  /**
   * Rows visible per bound. Scalar broadcasts to every line; a list maps by
   * effective line order (explicit `lineOrder`, else offline serving order).
   */
  rows?: number | readonly (number | undefined)[]
  /**
   * Visible rail lines, in this order. When set, unlisted serving lines
   * are hidden.
   */
  lineOrder?: readonly string[]
  pinFirst?: boolean
  /** Glance: line + direction priority; first is the anchor. */
  priority?: readonly GlancePriorityItem[]
  /** Glance: first two priority entries shown as two equal anchors. */
  pair?: boolean
}

export type BoardSlotsConfig = {
  p1?: readonly BoardPanelKind[]
  p2?: readonly BoardPanelKind[]
}

export type BoardBusConfig = {
  /** One stop id, or several comma-separated (see `board-bus-stops.ts`). */
  stop?: string
  /** Routes shown at each stop; a stop without an entry shows every route. */
  stopRoutes?: StopRoutes
  rows?: number
}

export type BoardRiverConfig = {
  /** One pier id, or several comma-separated. */
  stop?: string
  rows?: number
}

export type BoardCycleConfig = {
  docks?: readonly string[]
  surface?: BoardCycleSurface
  tiles?: number
}

export type BoardStatusConfig = {
  surface?: BoardStatusSurface
  tiles?: number
  lines?: readonly string[]
  overview?: BoardStatusOverview
  list?: BoardStatusList
  dwell?: number
}

export type BoardConfig = {
  key?: string
  stop?: string
  stopName?: string
  behaviour: BoardBehaviour
  /** Room-distance glance Board; omit for the ordinary scrolling Board. */
  view?: BoardView
  slots: BoardSlotsConfig
  arrivals: BoardArrivalsConfig
  bus: BoardBusConfig
  river: BoardRiverConfig
  cycle: BoardCycleConfig
  status: BoardStatusConfig
}

export const DEFAULT_BOARD_CONFIG: BoardConfig = {
  behaviour: BOARD_SETTINGS.behaviour.defaultValue,
  slots: {},
  arrivals: {},
  bus: {},
  river: {},
  cycle: {},
  status: {},
}

/**
 * One hash-fragment param that will appear in the shareable URL.
 * `setting` maps back to the Config form field (or the key slot).
 * `text` is the literal `param=value` slice (commas already decoded).
 */
export type BoardHrefSegment = {
  setting: BoardSettingId | "key"
  text: string
}

const paramsFromInput = (input: string | URLSearchParams): URLSearchParams => {
  if (input instanceof URLSearchParams) return input
  const raw = input.startsWith("#") ? input.slice(1) : input
  return new URLSearchParams(raw)
}

/** Parse a hash string (`#key=…&stop=…`) or URLSearchParams with safe fallbacks. */
export const parseBoardConfig = (
  input: string | URLSearchParams = ""
): BoardConfig => {
  const params = paramsFromInput(input)

  const stationIds = parseBusStopIds([
    params.get("stop") ?? "",
    ...(params.get("a.more") ?? "").split(","),
  ])
  const stop = stationIds[0]
  const stopName =
    parseOptionalString(params.get("stopName") ?? "") ?? undefined
  const key = parseOptionalString(params.get("key") ?? "") ?? undefined
  const behaviour =
    parseBehaviour(params.get("behaviour") ?? "") ??
    parseBehaviour(params.get("mode") ?? "") ??
    DEFAULT_BOARD_CONFIG.behaviour
  // `view=glance` wins; legacy `layout=square` maps to glance.
  const explicitView = parseView(params.get("view") ?? "")
  const legacyLayout = parseLegacyLayoutAsView(params.get("layout") ?? "")
  const view: BoardView | undefined =
    explicitView ?? (legacyLayout === "glance" ? "glance" : undefined)

  const arrivals: BoardArrivalsConfig = {}
  if (stationIds.length > 1) arrivals.moreStops = stationIds.slice(1)
  const rows = parseArrivalsRows(params.get("a.rows"))
  if (rows !== undefined) arrivals.rows = rows
  const lineOrder = parseArrivalsLines(params.get("a.lines"))
  if (lineOrder !== undefined) arrivals.lineOrder = lineOrder
  const pinFirst = parseBooleanFlag(params.get("a.pinFirst") ?? "")
  if (pinFirst !== undefined) arrivals.pinFirst = pinFirst
  const priority = parseGlancePriority(params.get("a.priority"))
  if (priority !== undefined) arrivals.priority = priority
  const pair = parseBooleanFlag(params.get("a.pair") ?? "")
  if (pair !== undefined) arrivals.pair = pair

  const slots: BoardSlotsConfig = {}
  const hasP1 = params.has("p1")
  const hasP2 = params.has("p2")
  if (hasP1) slots.p1 = parseBoardPanels(params.get("p1")) ?? []
  if (hasP2) slots.p2 = parseBoardPanels(params.get("p2")) ?? []

  const bus: BoardBusConfig = {}
  const perStop = parseBusStopRoutes(params.get("b.sr"))
  const busStop =
    serializeBusStopIds(params.get("b.stop")) ??
    serializeBusStopIds(perStop.stopIds)
  if (busStop) bus.stop = busStop
  const stopRoutes = params.has("b.sr")
    ? perStop.routes
    : busStopRoutesFromBoardWide(
        parseBusStopIds(busStop),
        parseRouteIdList(params.get(LEGACY_BUS_ROUTES_PARAM))
      )
  if (Object.keys(stopRoutes).length > 0) bus.stopRoutes = stopRoutes
  const busRows = parseRowsItem(params.get("b.rows") ?? "")
  if (busRows !== undefined) bus.rows = busRows

  const river: BoardRiverConfig = {}
  const riverStop = serializeBusStopIds(params.get("r.stop"))
  if (riverStop) river.stop = riverStop
  const riverRows = parseRowsItem(params.get("r.rows") ?? "")
  if (riverRows !== undefined) river.rows = riverRows

  const cycle: BoardCycleConfig = {}
  const docks = parseDockIdList(params.get("c.docks"))
  if (docks !== undefined) cycle.docks = docks
  const cycleSurface = parseCycleSurface(params.get("c.surface") ?? "")
  if (cycleSurface !== undefined) cycle.surface = cycleSurface
  const cycleTiles = parseRowsItem(params.get("c.tiles") ?? "")
  if (cycleTiles !== undefined) cycle.tiles = Math.max(1, cycleTiles)

  const status: BoardStatusConfig = {}
  const surface = parseStatusSurface(params.get("s.surface") ?? "")
  if (surface !== undefined) status.surface = surface
  const tiles = parseRowsItem(params.get("s.tiles") ?? "")
  if (tiles !== undefined) status.tiles = tiles
  const statusLines = parseArrivalsLines(params.get("s.lines"))
  if (statusLines !== undefined) status.lines = statusLines
  const overview = parseStatusOverview(params.get("s.overview") ?? "")
  if (overview !== undefined) status.overview = overview
  const statusList = parseStatusList(params.get("s.list") ?? "")
  if (statusList !== undefined) status.list = statusList
  const dwell = parseDwellSeconds(params.get("s.dwell") ?? "")
  if (dwell !== undefined) status.dwell = dwell

  return {
    key,
    stop,
    stopName,
    behaviour,
    ...(view ? { view } : {}),
    slots,
    arrivals,
    bus,
    river,
    cycle,
    status,
  }
}

/**
 * Encode a param=value pair the same way `URLSearchParams` would, then leave
 * commas literal so list values stay readable in the fragment.
 */
const encodeSegment = (param: string, value: string): string =>
  new URLSearchParams({ [param]: value }).toString().replace(/%2C/gi, ",")

const KNOWN_HASH_PARAMS = new Set<string>([
  BOARD_SETTINGS.stop.param,
  BOARD_SETTINGS.stopName.param,
  BOARD_SETTINGS.behaviour.param,
  BOARD_SETTINGS.view.param,
  // Legacy aliases — still accepted on parse, never written.
  "layout",
  "density",
  LEGACY_BUS_ROUTES_PARAM,
  BOARD_SETTINGS.arrivalsMore.param,
  BOARD_SETTINGS.slot1.param,
  BOARD_SETTINGS.slot2.param,
  BOARD_SETTINGS.arrivalsRows.param,
  BOARD_SETTINGS.arrivalsLines.param,
  BOARD_SETTINGS.arrivalsPinFirst.param,
  BOARD_SETTINGS.arrivalsPriority.param,
  BOARD_SETTINGS.arrivalsPair.param,
  BOARD_SETTINGS.busStop.param,
  BOARD_SETTINGS.busRoutes.param,
  BOARD_SETTINGS.busRows.param,
  BOARD_SETTINGS.riverStop.param,
  BOARD_SETTINGS.riverRows.param,
  BOARD_SETTINGS.cycleDocks.param,
  BOARD_SETTINGS.cycleSurface.param,
  BOARD_SETTINGS.cycleTiles.param,
  BOARD_SETTINGS.statusSurface.param,
  BOARD_SETTINGS.statusTiles.param,
  BOARD_SETTINGS.statusLines.param,
  BOARD_SETTINGS.statusOverview.param,
  BOARD_SETTINGS.statusList.param,
  BOARD_SETTINGS.statusDwell.param,
  "mode",
  "fit",
  "key",
])

/** True when the fragment has at least one known board param (not just junk). */
export const hashHasBoardConfig = (
  input: string | URLSearchParams
): boolean => {
  const params = paramsFromInput(input)
  for (const key of params.keys()) {
    if (KNOWN_HASH_PARAMS.has(key)) return true
  }
  return false
}

/** Unknown fragment params, encoded the same way as known segments. */
export const collectUnknownBoardParams = (
  input: string | URLSearchParams
): string[] => {
  const params = paramsFromInput(input)
  const extras: string[] = []
  for (const [key, value] of params) {
    if (KNOWN_HASH_PARAMS.has(key)) continue
    extras.push(encodeSegment(key, value))
  }
  return extras
}

const mergeBoardConfig = (
  next: Partial<BoardConfig>,
  base: BoardConfig
): BoardConfig => ({
  ...base,
  ...next,
  slots: {
    ...base.slots,
    ...next.slots,
  },
  arrivals: {
    ...base.arrivals,
    ...next.arrivals,
  },
  bus: {
    ...base.bus,
    ...next.bus,
  },
  river: {
    ...base.river,
    ...next.river,
  },
  cycle: {
    ...base.cycle,
    ...next.cycle,
  },
  status: {
    ...base.status,
    ...next.status,
  },
})

/**
 * Ordered hash segments that will appear in the shareable URL.
 * Same omit-default rules as `buildBoardHref` — shared so the Config legend
 * and the Launch URL never drift.
 */
export const describeBoardHrefSegments = (
  next: Partial<BoardConfig> = {},
  base: BoardConfig = DEFAULT_BOARD_CONFIG
): BoardHrefSegment[] => {
  const merged = mergeBoardConfig(next, base)
  const segments: BoardHrefSegment[] = []

  if (merged.stop) {
    segments.push({
      setting: "stop",
      text: encodeSegment(BOARD_SETTINGS.stop.param, merged.stop),
    })
  }
  if (merged.stopName) {
    segments.push({
      setting: "stopName",
      text: encodeSegment(BOARD_SETTINGS.stopName.param, merged.stopName),
    })
  }
  if (!isDefaultBoardSlots(merged.slots.p1, merged.slots.p2)) {
    if (merged.slots.p1 !== undefined) {
      segments.push({
        setting: "slot1",
        text: encodeSegment(
          BOARD_SETTINGS.slot1.param,
          serializeBoardPanels(merged.slots.p1) ?? ""
        ),
      })
    }
    if (merged.slots.p2 !== undefined && merged.slots.p2.length > 0) {
      const slot2 = serializeBoardPanels(merged.slots.p2)
      if (slot2) {
        segments.push({
          setting: "slot2",
          text: encodeSegment(BOARD_SETTINGS.slot2.param, slot2),
        })
      }
    }
  }
  if (!BOARD_SETTINGS.behaviour.isDefault(merged.behaviour)) {
    segments.push({
      setting: "behaviour",
      text: encodeSegment(BOARD_SETTINGS.behaviour.param, merged.behaviour),
    })
  }
  if (
    merged.view !== undefined &&
    !BOARD_SETTINGS.view.isDefault(merged.view)
  ) {
    segments.push({
      setting: "view",
      text: encodeSegment(BOARD_SETTINGS.view.param, merged.view),
    })
  }

  // Any explicit a.rows (scalar broadcast or list) serializes; empty omits.
  if (merged.arrivals.rows !== undefined) {
    if (typeof merged.arrivals.rows === "number") {
      const rowsSerialized = serializeArrivalsRows(merged.arrivals.rows)
      if (rowsSerialized !== undefined) {
        segments.push({
          setting: "arrivalsRows",
          text: encodeSegment(
            BOARD_SETTINGS.arrivalsRows.param,
            rowsSerialized
          ),
        })
      }
    } else {
      const listSerialized = serializeArrivalsRows(merged.arrivals.rows)
      if (listSerialized !== undefined) {
        segments.push({
          setting: "arrivalsRows",
          text: encodeSegment(
            BOARD_SETTINGS.arrivalsRows.param,
            listSerialized
          ),
        })
      }
    }
  }

  const moreStops = serializeBusStopIds(
    parseBusStopIds(merged.arrivals.moreStops).filter(
      (id) => id !== merged.stop
    )
  )
  if (merged.stop && moreStops) {
    segments.push({
      setting: "arrivalsMore",
      text: encodeSegment(BOARD_SETTINGS.arrivalsMore.param, moreStops),
    })
  }

  const linesSerialized = serializeArrivalsLines(merged.arrivals.lineOrder)
  if (linesSerialized !== undefined) {
    segments.push({
      setting: "arrivalsLines",
      text: encodeSegment(BOARD_SETTINGS.arrivalsLines.param, linesSerialized),
    })
  }

  const prioritySerialized = serializeGlancePriority(merged.arrivals.priority)
  if (prioritySerialized !== undefined) {
    segments.push({
      setting: "arrivalsPriority",
      text: encodeSegment(
        BOARD_SETTINGS.arrivalsPriority.param,
        prioritySerialized
      ),
    })
  }

  if (
    merged.arrivals.pair !== undefined &&
    !BOARD_SETTINGS.arrivalsPair.isDefault(merged.arrivals.pair)
  ) {
    segments.push({
      setting: "arrivalsPair",
      text: encodeSegment(
        BOARD_SETTINGS.arrivalsPair.param,
        BOARD_SETTINGS.arrivalsPair.serialize(merged.arrivals.pair)
      ),
    })
  }

  if (
    merged.arrivals.pinFirst !== undefined &&
    !BOARD_SETTINGS.arrivalsPinFirst.isDefault(merged.arrivals.pinFirst)
  ) {
    segments.push({
      setting: "arrivalsPinFirst",
      text: encodeSegment(
        BOARD_SETTINGS.arrivalsPinFirst.param,
        BOARD_SETTINGS.arrivalsPinFirst.serialize(merged.arrivals.pinFirst)
      ),
    })
  }

  const busStops = serializeBusStopIds(merged.bus.stop)
  if (busStops) {
    segments.push({
      setting: "busStop",
      text: encodeSegment(BOARD_SETTINGS.busStop.param, busStops),
    })
  }
  const busRoutesSerialized = serializeBusStopRoutes(
    parseBusStopIds(busStops),
    merged.bus.stopRoutes
  )
  if (busRoutesSerialized !== undefined) {
    segments.push({
      setting: "busRoutes",
      // The `:` between a stop and its routes stays readable, like the commas.
      text: encodeSegment(
        BOARD_SETTINGS.busRoutes.param,
        busRoutesSerialized
      ).replace(/%3A/gi, ":"),
    })
  }
  if (
    merged.bus.rows !== undefined &&
    !BOARD_SETTINGS.busRows.isDefault(merged.bus.rows)
  ) {
    segments.push({
      setting: "busRows",
      text: encodeSegment(
        BOARD_SETTINGS.busRows.param,
        BOARD_SETTINGS.busRows.serialize(merged.bus.rows)
      ),
    })
  }

  const riverStops = serializeBusStopIds(merged.river.stop)
  if (riverStops) {
    segments.push({
      setting: "riverStop",
      text: encodeSegment(BOARD_SETTINGS.riverStop.param, riverStops),
    })
  }
  if (
    merged.river.rows !== undefined &&
    !BOARD_SETTINGS.riverRows.isDefault(merged.river.rows)
  ) {
    segments.push({
      setting: "riverRows",
      text: encodeSegment(
        BOARD_SETTINGS.riverRows.param,
        BOARD_SETTINGS.riverRows.serialize(merged.river.rows)
      ),
    })
  }

  const docksSerialized = serializeDockIdList(merged.cycle.docks)
  if (docksSerialized !== undefined) {
    segments.push({
      setting: "cycleDocks",
      text: encodeSegment(BOARD_SETTINGS.cycleDocks.param, docksSerialized),
    })
  }
  if (
    merged.cycle.surface !== undefined &&
    !BOARD_SETTINGS.cycleSurface.isDefault(merged.cycle.surface)
  ) {
    segments.push({
      setting: "cycleSurface",
      text: encodeSegment(
        BOARD_SETTINGS.cycleSurface.param,
        BOARD_SETTINGS.cycleSurface.serialize(merged.cycle.surface)
      ),
    })
  }
  if (
    merged.cycle.tiles !== undefined &&
    !BOARD_SETTINGS.cycleTiles.isDefault(merged.cycle.tiles)
  ) {
    segments.push({
      setting: "cycleTiles",
      text: encodeSegment(
        BOARD_SETTINGS.cycleTiles.param,
        BOARD_SETTINGS.cycleTiles.serialize(merged.cycle.tiles)
      ),
    })
  }

  if (
    merged.status.surface !== undefined &&
    !BOARD_SETTINGS.statusSurface.isDefault(merged.status.surface)
  ) {
    segments.push({
      setting: "statusSurface",
      text: encodeSegment(
        BOARD_SETTINGS.statusSurface.param,
        merged.status.surface
      ),
    })
  }
  if (
    merged.status.tiles !== undefined &&
    !BOARD_SETTINGS.statusTiles.isDefault(merged.status.tiles)
  ) {
    segments.push({
      setting: "statusTiles",
      text: encodeSegment(
        BOARD_SETTINGS.statusTiles.param,
        BOARD_SETTINGS.statusTiles.serialize(merged.status.tiles)
      ),
    })
  }
  const statusLinesSerialized = serializeArrivalsLines(merged.status.lines)
  if (statusLinesSerialized !== undefined) {
    segments.push({
      setting: "statusLines",
      text: encodeSegment(
        BOARD_SETTINGS.statusLines.param,
        statusLinesSerialized
      ),
    })
  }
  if (merged.status.list !== undefined) {
    segments.push({
      setting: "statusList",
      text: encodeSegment(BOARD_SETTINGS.statusList.param, merged.status.list),
    })
  }
  if (
    merged.status.overview !== undefined &&
    !BOARD_SETTINGS.statusOverview.isDefault(merged.status.overview)
  ) {
    segments.push({
      setting: "statusOverview",
      text: encodeSegment(
        BOARD_SETTINGS.statusOverview.param,
        merged.status.overview
      ),
    })
  }
  if (
    merged.status.dwell !== undefined &&
    !BOARD_SETTINGS.statusDwell.isDefault(merged.status.dwell)
  ) {
    segments.push({
      setting: "statusDwell",
      text: encodeSegment(
        BOARD_SETTINGS.statusDwell.param,
        BOARD_SETTINGS.statusDwell.serialize(merged.status.dwell)
      ),
    })
  }

  if (merged.key) {
    segments.push({
      setting: "key",
      text: encodeSegment("key", merged.key),
    })
  }

  return segments
}

/**
 * Query string crawlers can see: stop id and optional display name.
 * Hash still carries the full board (including stop) for the client.
 */
export const boardShareQueryFromConfig = (
  next: Partial<BoardConfig> = {},
  base: BoardConfig = DEFAULT_BOARD_CONFIG
): string => {
  const merged = mergeBoardConfig(next, base)
  const parts: string[] = []
  if (merged.stop) {
    parts.push(encodeSegment(BOARD_SETTINGS.stop.param, merged.stop))
  }
  if (merged.stopName) {
    parts.push(encodeSegment(BOARD_SETTINGS.stopName.param, merged.stopName))
  }
  const linesSerialized = serializeArrivalsLines(merged.arrivals.lineOrder)
  if (linesSerialized) {
    parts.push(
      encodeSegment(BOARD_SETTINGS.arrivalsLines.param, linesSerialized)
    )
  }
  return parts.join("&")
}

/** Hash portion of a Board href (`#stop=…`), or `""` when none. */
export const boardHashFromHref = (href: string): string => {
  const index = href.indexOf("#")
  return index === -1 ? "" : href.slice(index)
}

/**
 * Build a shareable `/board/view` href.
 * When a stop is set: `?stop=…&stopName=…#stop=…&…` so OG/metadata see the
 * station while the client keeps reading the hash. Omits default
 * behaviour/arrivals/status. Empty config yields the bare path. Key stays
 * in the hash only, always last when present.
 */
export const buildBoardHref = (
  next: Partial<BoardConfig> = {},
  base: BoardConfig = DEFAULT_BOARD_CONFIG
): string => {
  const segments = describeBoardHrefSegments(next, base)
  const query = boardShareQueryFromConfig(next, base)
  const hash =
    segments.length === 0
      ? ""
      : `#${segments.map((segment) => segment.text).join("&")}`
  if (!query && !hash) return BOARD_VIEW_PATH
  if (!query) return `${BOARD_VIEW_PATH}${hash}`
  return `${BOARD_VIEW_PATH}?${query}${hash}`
}

/** Hash fragment for a config (`#stop=…`), or `""` when the path is bare. */
export const boardHashFromConfig = (
  next: Partial<BoardConfig> = {},
  base: BoardConfig = DEFAULT_BOARD_CONFIG
): string => {
  const href = buildBoardHref(next, base)
  const index = href.indexOf("#")
  return index === -1 ? "" : href.slice(index)
}

/**
 * Parse then re-serialize a hash so common mistakes become the canonical
 * fragment: trim, clamp, drop invalid slots / unknown line ids, omit
 * default behaviour, strip empty values. Unknown params are kept (J10)
 * forward-compat) and sit just before `key`.
 */
export const normalizeBoardHash = (
  input: string | URLSearchParams = "",
  override: Partial<BoardConfig> = {}
): string => {
  const parsed = parseBoardConfig(input)
  const config = mergeBoardConfig(override, parsed)
  const segments = describeBoardHrefSegments(config)
  const extras = collectUnknownBoardParams(input)
  const texts = segments.map((segment) => segment.text)
  if (extras.length > 0) {
    const keyIndex = segments.findIndex((segment) => segment.setting === "key")
    if (keyIndex === -1) {
      texts.push(...extras)
    } else {
      texts.splice(keyIndex, 0, ...extras)
    }
  }
  return texts.length === 0 ? "" : `#${texts.join("&")}`
}

/**
 * An old link can name a station the catalog does not know (a typo, or a
 * station since renamed). It is dropped as the link is read: no row in the
 * editor, no "Couldn't load arrivals" section on the Board, and a saved
 * Board writes the link without it.
 */
export const dropUnknownStations = (
  config: BoardConfig,
  stationNames: BoardStationNamesIndex
): BoardConfig => {
  const more = config.arrivals.moreStops
  if (!more?.length) return config
  const known = more.filter((id) => stationNames[id] !== undefined)
  if (known.length === more.length) return config
  const arrivals = { ...config.arrivals }
  if (known.length > 0) arrivals.moreStops = known
  else delete arrivals.moreStops
  return { ...config, arrivals }
}

/**
 * A link can carry an interchange id (`HUBKGX`) where a station id belongs.
 * Hub ids stay internal, so the link is read as the station that carries the
 * hub's arrivals; any repeat that leaves behind is dropped. Hub ids with no
 * known station are left for `dropUnknownStations`. Returns `config` itself
 * when nothing changed.
 */
export const resolveHubStations = (
  config: BoardConfig,
  hubStationIds: Readonly<Record<string, string>>
): BoardConfig => {
  const resolve = (id: string): string =>
    (Object.hasOwn(hubStationIds, id) ? hubStationIds[id] : undefined) ?? id
  const stop = config.stop === undefined ? undefined : resolve(config.stop)
  const more = config.arrivals.moreStops
  const resolvedMore = more?.map(resolve)
  const changed =
    stop !== config.stop ||
    (resolvedMore?.some((id, index) => id !== more?.[index]) ?? false)
  if (!changed) return config
  const next: BoardConfig = { ...config, stop }
  if (resolvedMore) {
    const seen = new Set<string>(stop === undefined ? [] : [stop])
    const unique = resolvedMore.filter((id) => {
      if (seen.has(id)) return false
      seen.add(id)
      return true
    })
    const arrivals = { ...config.arrivals }
    if (unique.length > 0) arrivals.moreStops = unique
    else delete arrivals.moreStops
    next.arrivals = arrivals
  }
  return next
}
