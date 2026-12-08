/**
 * Staged Board builder draft. One persistent draft per browser.
 * Analytics must never receive keys, coordinates, or raw searches.
 */

import { LINE_ORDER } from "tfl-ts"
import { boardTrainsStationLines, stationStatusLines } from "@/lib/tfl/board-status-order"
import type { BoardStationLinesIndex } from "@/lib/tfl/board-station-lines"
import {
  BOARD_PANEL_KINDS,
  boardSlotsInclude,
  resolveBoardSlots,
  type BoardPanelKind,
} from "@/lib/tfl/board-panels"
import {
  busStopRoutesFromBoardWide,
  parseBusStopIds,
  serializeBusStopIds,
} from "@/lib/tfl/board-bus-stops"
import { routesOf, type StopRoutes } from "@/lib/tfl/customise-selection"
import type { BoardConfig } from "@/lib/tfl/board-url-state"

export const BOARD_SETUP_STAGES = [1, 2, 3, 4, 5] as const
export type BoardSetupStage = (typeof BOARD_SETUP_STAGES)[number]

export type BoardScreenProfile = "small" | "large" | "square"
export type BoardSetupKeyMode = "own" | "shared" | "skipped"
export type BoardNearbyMode = "bus" | "river" | "cycle"

export const BOARD_SETUP_DRAFT_STORAGE_KEY = "tfl-board-setup-draft.v2"
/** Read when there is no v2 draft; never written or removed. */
export const BOARD_SETUP_DRAFT_V1_STORAGE_KEY = "tfl-board-setup-draft.v1"

export type BoardSetupDraft = {
  id: string
  stage: BoardSetupStage
  screenProfile: BoardScreenProfile | null
  stopId: string | null
  /** Stations after `stopId` (`a.more`), in the order they were chosen. */
  moreStopIds: readonly string[]
  stopName: string | null
  continueWithoutStop: boolean
  locationUsed: boolean
  lineIds: readonly string[]
  nearbyModes: readonly BoardNearbyMode[]
  /** `b.stop`: one id or several, comma-separated. */
  busStopId: string | null
  /**
   * The user chose these bus stops (or the link set them): a station pick
   * keeps them. False: the nearest stops, which follow the station.
   */
  busStopsCustom: boolean
  /** Routes shown at each stop (`b.sr`); a stop without an entry shows them all. */
  busStopRoutes: StopRoutes
  /** `r.stop`: one id or several, comma-separated. */
  riverStopId: string | null
  cycleDockIds: readonly string[]
  /** The user chose these docks (or the link set them): a station pick keeps them. */
  cycleDocksCustom: boolean
  statusTab: "stations" | "all"
  statusStations: { added: readonly string[]; removed: readonly string[]; order: readonly string[] | null }
  statusAllLines: readonly string[] | null
  statusLineIds: readonly string[]
  keyMode: BoardSetupKeyMode | null
  setupStarted: boolean
  completedStages: readonly BoardSetupStage[]
  setupCompleted: boolean
  /** Panel layout set in a Customise variant; `null` keeps the builder's default panels. */
  layout: BoardCustomiseLayout | null
}

export type BoardPanelColumn = "p1" | "p2"

export type BoardCustomisePanel = {
  kind: BoardPanelKind
  column: BoardPanelColumn
  on: boolean
}

export type BoardCustomiseLayout = {
  /** Every panel kind once, in stack order within its column. */
  panels: readonly BoardCustomisePanel[]
  /** Rows / tiles per panel; 0 is Full. Missing means the board default. */
  heights: Partial<Record<BoardPanelKind, number>>
  /** "Only show this": the one panel on the board, others keep their state. */
  solo: BoardPanelKind | null
}

export const BOARD_STAGE_LABELS: Record<BoardSetupStage, string> = {
  1: "Screen",
  2: "Stop",
  3: "Services",
  4: "Live data",
  5: "Ready",
}

const isStage = (value: unknown): value is BoardSetupStage =>
  value === 1 || value === 2 || value === 3 || value === 4 || value === 5

const isScreenProfile = (value: unknown): value is BoardScreenProfile =>
  value === "small" || value === "large" || value === "square"

const isKeyMode = (value: unknown): value is BoardSetupKeyMode =>
  value === "own" || value === "shared" || value === "skipped"

const isNearbyMode = (value: unknown): value is BoardNearbyMode =>
  value === "bus" || value === "river" || value === "cycle"

export const createBoardSetupDraft = (id = "pending"): BoardSetupDraft => ({
  id,
  stage: 1,
  screenProfile: null,
  stopId: null,
  moreStopIds: [],
  stopName: null,
  continueWithoutStop: false,
  locationUsed: false,
  lineIds: [],
  nearbyModes: [],
  busStopId: null,
  busStopsCustom: false,
  busStopRoutes: {},
  riverStopId: null,
  cycleDockIds: [],
  cycleDocksCustom: false,
  statusTab: "stations",
  statusStations: { added: [], removed: [], order: null },
  statusAllLines: null,
  statusLineIds: [],
  keyMode: null,
  setupStarted: false,
  completedStages: [],
  setupCompleted: false,
  layout: null,
})

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

const isPanelKind = (value: unknown): value is BoardPanelKind =>
  (BOARD_PANEL_KINDS as readonly unknown[]).includes(value)

const stringList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : []

export const parseBoardCustomiseLayout = (
  value: unknown
): BoardCustomiseLayout | null => {
  if (!isRecord(value) || !Array.isArray(value.panels)) return null
  const seen = new Set<BoardPanelKind>()
  const panels: BoardCustomisePanel[] = []
  for (const raw of value.panels) {
    if (!isRecord(raw) || !isPanelKind(raw.kind) || seen.has(raw.kind)) continue
    seen.add(raw.kind)
    panels.push({
      kind: raw.kind,
      column: raw.column === "p2" ? "p2" : "p1",
      on: raw.on === true,
    })
  }
  for (const kind of BOARD_PANEL_KINDS) {
    if (!seen.has(kind)) {
      panels.push({ kind, column: kind === "status" ? "p2" : "p1", on: false })
    }
  }
  const heights: Partial<Record<BoardPanelKind, number>> = {}
  if (isRecord(value.heights)) {
    for (const kind of BOARD_PANEL_KINDS) {
      const height = value.heights[kind]
      if (
        typeof height === "number" &&
        Number.isInteger(height) &&
        height >= 0
      ) {
        heights[kind] = height
      }
    }
  }
  return {
    panels,
    heights,
    solo: isPanelKind(value.solo) ? value.solo : null,
  }
}

/** Older drafts may store the stage as a string or past 5; read what we can. */
const migrateStage = (
  value: unknown,
  completedStages: readonly BoardSetupStage[]
): BoardSetupStage | null => {
  const number =
    typeof value === "string" && value.trim() !== "" ? Number(value) : value
  if (isStage(number)) return number
  if (completedStages.length > 0) {
    return Math.min(5, Math.max(...completedStages) + 1) as BoardSetupStage
  }
  return null
}

const LEGACY_DRAFT_ID = "draft-local"

const parseStopRoutes = (value: unknown): StopRoutes =>
  isRecord(value)
    ? Object.fromEntries(
        Object.entries(value)
          .map(([id, routes]) => [id, stringList(routes)] as const)
          .filter(([, routes]) => routes.length > 0)
      )
    : {}

/** What v2 stores: every mode's choice as a list, and each bus stop's routes. */
export const boardSetupDraftToV2 = (draft: BoardSetupDraft) => {
  const { stopId, moreStopIds, busStopId, riverStopId, ...rest } = draft
  const busStopIds = parseBusStopIds(busStopId)
  return {
    ...rest,
    stopIds: stopId ? [stopId, ...moreStopIds] : [],
    busStopIds,
    busStopRoutes: Object.fromEntries(
      busStopIds.map((id) => [id, routesOf(draft.busStopRoutes, id) ?? null])
    ),
    riverStopIds: parseBusStopIds(riverStopId),
  }
}

/**
 * The stored draft: v2, else v1 with its single choices as one-item lists.
 * `boardWideRoutes` are an older link's `b.routes`, which v1 never stored.
 */
export const readStoredBoardSetupDraft = (
  v2: unknown,
  v1: unknown,
  boardWideRoutes?: readonly string[]
): BoardSetupDraft | null => {
  if (isRecord(v2)) {
    const [stopId, ...moreStopIds] = parseBusStopIds(stringList(v2.stopIds))
    const draft = parseBoardSetupDraft({
      ...v2,
      stopId,
      moreStopIds,
      busStopId: stringList(v2.busStopIds).join(","),
      riverStopId: stringList(v2.riverStopIds).join(","),
    })
    if (draft) return draft
  }
  const draft = parseBoardSetupDraft(v1)
  return (
    draft && {
      ...draft,
      busStopRoutes: busStopRoutesFromBoardWide(
        parseBusStopIds(draft.busStopId),
        boardWideRoutes
      ),
    }
  )
}

export const parseBoardSetupDraft = (value: unknown): BoardSetupDraft | null => {
  if (!isRecord(value)) return null
  const stopId =
    typeof value.stopId === "string" && value.stopId.trim()
      ? value.stopId.trim()
      : null

  const completedStages = Array.isArray(value.completedStages)
    ? value.completedStages.filter(isStage)
    : []
  // A draft that holds a station is never thrown away for a missing id or an
  // unreadable stage: the returning visitor keeps their stop.
  const stage =
    migrateStage(value.stage, completedStages) ??
    (stopId ? (value.setupCompleted === true ? 5 : 2) : null)
  if (stage === null) return null
  const id =
    typeof value.id === "string" && value.id
      ? value.id
      : stopId
        ? LEGACY_DRAFT_ID
        : null
  if (id === null) return null

  return {
    id,
    stage,
    screenProfile: isScreenProfile(value.screenProfile)
      ? value.screenProfile
      : null,
    stopId,
    moreStopIds: stopId
      ? parseBusStopIds(stringList(value.moreStopIds)).filter(
          (item) => item !== stopId
        )
      : [],
    stopName:
      typeof value.stopName === "string" && value.stopName.trim()
        ? value.stopName
        : null,
    continueWithoutStop: value.continueWithoutStop === true,
    locationUsed: value.locationUsed === true,
    lineIds: [...new Set(stringList(value.lineIds))],
    nearbyModes: Array.isArray(value.nearbyModes)
      ? value.nearbyModes.filter(isNearbyMode)
      : [],
    busStopId:
      typeof value.busStopId === "string"
        ? (serializeBusStopIds(value.busStopId) ?? null)
        : null,
    busStopsCustom: value.busStopsCustom === true,
    busStopRoutes: parseStopRoutes(value.busStopRoutes),
    riverStopId:
      typeof value.riverStopId === "string"
        ? (serializeBusStopIds(value.riverStopId) ?? null)
        : null,
    cycleDockIds: Array.isArray(value.cycleDockIds)
      ? value.cycleDockIds.filter((item): item is string => typeof item === "string")
      : [],
    cycleDocksCustom: value.cycleDocksCustom === true,
    statusTab: value.statusTab === "stations" || value.statusTab === "all"
      ? value.statusTab
      : Array.isArray(value.statusOrder) || value.statusOnlyThese !== true ? "all" : "stations",
    statusStations: isRecord(value.statusStations)
      ? {
          added: stringList(value.statusStations.added),
          removed: stringList(value.statusStations.removed),
          order: Array.isArray(value.statusStations.order) ? stringList(value.statusStations.order) : null,
        }
      : { added: [], removed: [], order: null },
    statusAllLines: Array.isArray(value.statusAllLines)
      ? stringList(value.statusAllLines)
      : Array.isArray(value.statusOrder) && value.statusTab === undefined ? stringList(value.statusOrder) : null,
    statusLineIds: Array.isArray(value.statusLineIds)
      ? value.statusLineIds.filter(
          (item): item is string => typeof item === "string"
        )
      : [],
    keyMode: isKeyMode(value.keyMode) ? value.keyMode : null,
    setupStarted: value.setupStarted === true,
    completedStages,
    setupCompleted: value.setupCompleted === true,
    layout: parseBoardCustomiseLayout(value.layout),
  }
}

/** First Continue or a change from the recommended screen starts setup. */
export const markBoardSetupStarted = (draft: BoardSetupDraft): BoardSetupDraft => {
  if (draft.setupStarted) return draft
  return { ...draft, setupStarted: true }
}

export const completeBoardStage = (
  draft: BoardSetupDraft,
  stage: BoardSetupStage
): BoardSetupDraft => {
  if (draft.completedStages.includes(stage)) {
    return {
      ...draft,
      stage: stage < 5 ? ((stage + 1) as BoardSetupStage) : 5,
    }
  }
  return {
    ...draft,
    stage: stage < 5 ? ((stage + 1) as BoardSetupStage) : 5,
    completedStages: [...draft.completedStages, stage],
  }
}

/** Fires once per draft on the first of: open fullscreen, copy link, or a rendered QR. */
export const markBoardSetupCompleted = (
  draft: BoardSetupDraft
): { draft: BoardSetupDraft; firstCompletion: boolean } => {
  if (draft.setupCompleted) {
    return { draft, firstCompletion: false }
  }
  return {
    draft: { ...draft, setupCompleted: true },
    firstCompletion: true,
  }
}

export const goToBoardStage = (
  draft: BoardSetupDraft,
  stage: BoardSetupStage
): BoardSetupDraft => ({ ...draft, stage })

export const detectScreenProfile = (
  width: number,
  height: number
): {
  profile: BoardScreenProfile
  orientation: "portrait" | "landscape"
} => {
  const orientation = width >= height ? "landscape" : "portrait"
  const shorter = Math.min(width, height)
  const longer = Math.max(width, height)
  const roughlySquare = longer > 0 && shorter / longer >= 0.88 && shorter >= 520
  if (roughlySquare) {
    return { profile: "square", orientation }
  }
  const profile: BoardScreenProfile =
    orientation === "landscape" || width >= 768 ? "large" : "small"
  return { profile, orientation }
}

export const BOARD_PREVIEW_SMALL_FRAME = { width: 390, height: 844 } as const
/** Matches the landing-hero iPad screen aspect (110.3998 × 82.2392). */
export const BOARD_PREVIEW_LARGE_FRAME = { width: 1280, height: 953 } as const
/** Square wall display (Apple HomeView-class). */
export const BOARD_PREVIEW_SQUARE_FRAME = { width: 1088, height: 1088 } as const

export type BoardPreviewFrame = {
  width: number
  height: number
  chrome: "phone" | "none"
  density: "compact" | "roomy" | "far"
}

/** Small = narrow/phone frame. Large = wide frame. Never fitted to the current viewport. */
export const previewFrameForProfile = (
  profile: BoardScreenProfile
): BoardPreviewFrame => {
  if (profile === "small") {
    return { ...BOARD_PREVIEW_SMALL_FRAME, chrome: "phone", density: "compact" }
  }
  if (profile === "square") {
    return { ...BOARD_PREVIEW_SQUARE_FRAME, chrome: "none", density: "far" }
  }
  return { ...BOARD_PREVIEW_LARGE_FRAME, chrome: "none", density: "roomy" }
}

const IMPORTED_COMPLETED_STAGES: readonly BoardSetupStage[] = [1, 2, 3, 4]

/**
 * Read a link's explicit status lines in their original order.
 */
const importedStatusOrder = (config: BoardConfig): string[] | null => {
  const lines = config.status.lines
  return lines?.length ? [...new Set(lines)] : null
}

/** Map a live board URL into a completed Ready-stage draft. */

export const draftFromBoardConfig = (
  config: BoardConfig,
  options?: { id?: string; screenProfile?: BoardScreenProfile | null; stationLines?: BoardStationLinesIndex }
): BoardSetupDraft => {
  const slots = resolveBoardSlots(config.slots.p1, config.slots.p2)
  const hasRail = boardSlotsInclude(slots, "rail")
  const hasBus =
    boardSlotsInclude(slots, "bus") || Boolean(config.bus.stop)
  const hasRiver =
    boardSlotsInclude(slots, "river") || Boolean(config.river.stop)
  const hasCycle =
    boardSlotsInclude(slots, "cycle") ||
    (config.cycle.docks?.length ?? 0) > 0
  const hasStatus = boardSlotsInclude(slots, "status")
  const stopId = config.stop?.trim() || null
  const nearbyModes: BoardNearbyMode[] = []
  if (hasBus) nearbyModes.push("bus")
  if (hasRiver) nearbyModes.push("river")
  if (hasCycle) nearbyModes.push("cycle")

  const lines = importedStatusOrder(config)
  const stations = options?.stationLines
    ? stationStatusLines(boardTrainsStationLines(config, options.stationLines))
    : []
  const defaults = stations.length ? stations : LINE_ORDER
  const statusTab = config.status.list ?? (lines || config.status.overview !== "selection" ? "all" : "stations")
  const importedAll = statusTab === "all" && lines
    ? config.status.list === undefined && config.status.overview !== "selection"
      ? [...lines, ...LINE_ORDER.filter((id) => !lines.includes(id))]
      : lines
    : null
  const stationSelection = statusTab === "stations" && lines ? lines : null
  const sameAsDefault = stationSelection?.length === defaults.length && stationSelection.every((id, i) => id === defaults[i])

  return {
    id: options?.id ?? "pending",
    stage: 5,
    screenProfile: options?.screenProfile ?? null,
    stopId,
    moreStopIds: [...(config.arrivals.moreStops ?? [])],
    stopName: config.stopName?.trim() || null,
    continueWithoutStop: !stopId && !hasRail && hasStatus,
    locationUsed: false,
    lineIds: [...(config.arrivals.lineOrder ?? [])],
    nearbyModes,
    busStopId: serializeBusStopIds(config.bus.stop) ?? null,
    busStopsCustom: Boolean(serializeBusStopIds(config.bus.stop)),
    busStopRoutes: config.bus.stopRoutes ?? {},
    riverStopId: config.river.stop?.trim() || null,
    cycleDockIds: [...(config.cycle.docks ?? [])],
    cycleDocksCustom: (config.cycle.docks ?? []).length > 0,
    statusTab,
    statusStations: stationSelection
      ? { added: stationSelection.filter((id) => !defaults.includes(id)), removed: defaults.filter((id) => !stationSelection.includes(id)), order: sameAsDefault ? null : stationSelection }
      : { added: [], removed: [], order: null },
    statusAllLines: importedAll,
    statusLineIds: [...(config.status.lines ?? [])],
    keyMode: config.key?.trim() ? "shared" : "skipped",
    setupStarted: true,
    completedStages: IMPORTED_COMPLETED_STAGES,
    setupCompleted: true,
    layout: null,
  }
}

/**
 * URL settings the draft does not own (rows, tiles, behaviour, slots, key).
 * The active status list determines the status overview.
 * `mergeBoardConfig(configFromDraft(draft), leftover)` should match the live board.
 */
export const leftoverBoardConfig = (
  config: BoardConfig
): Partial<BoardConfig> => {
  const leftover: Partial<BoardConfig> = {
    behaviour: config.behaviour,
    slots: config.slots,
  }
  if (config.view !== undefined) leftover.view = config.view
  const key = config.key?.trim()
  if (key) leftover.key = key

  const arrivals: BoardConfig["arrivals"] = {}
  if (config.arrivals.rows !== undefined) arrivals.rows = config.arrivals.rows
  if (config.arrivals.pinFirst !== undefined) {
    arrivals.pinFirst = config.arrivals.pinFirst
  }
  if (Object.keys(arrivals).length > 0) leftover.arrivals = arrivals

  const bus: BoardConfig["bus"] = {}
  if (config.bus.rows !== undefined) bus.rows = config.bus.rows
  if (Object.keys(bus).length > 0) leftover.bus = bus

  const river: BoardConfig["river"] = {}
  if (config.river.rows !== undefined) river.rows = config.river.rows
  if (Object.keys(river).length > 0) leftover.river = river

  const cycle: BoardConfig["cycle"] = {}
  if (config.cycle.surface) cycle.surface = config.cycle.surface
  if (config.cycle.tiles !== undefined) cycle.tiles = config.cycle.tiles
  if (Object.keys(cycle).length > 0) leftover.cycle = cycle

  const status: BoardConfig["status"] = {}
  if (config.status.surface) status.surface = config.status.surface
  if (config.status.tiles !== undefined) status.tiles = config.status.tiles
  if (config.status.dwell !== undefined) status.dwell = config.status.dwell
  if (Object.keys(status).length > 0) leftover.status = status

  return leftover
}
