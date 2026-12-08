"use client"

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { LINE_ORDER } from "tfl-ts"
import { BoardPreview } from "@/components/board/board-preview"
import {
  BoardBuilderOverrides,
  BoardPreviewModePills,
} from "@/components/board/board-preview-mode"
import { BoardShareCard } from "@/components/board/board-share-card"
import { boardShortPath, encodeBoardShortSlug } from "@/lib/tfl/board-short-link"
import { CustomiseShell } from "@/components/board/customise/customise-shell"
import { EditorSheet, OverviewSheet } from "@/components/board/customise/editor-sheet"
import type {
  CustomiseController,
  PanelTarget,
} from "@/components/board/customise/types"
import { CustomiseVariantR } from "@/components/board/customise/variant-r"
import { CUSTOMISE_PANEL_LABEL } from "@/lib/tfl/board-customise"
import { useUserTflCredentials } from "@/components/user-tfl-credentials-provider"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ChevronDownIcon, LocateFixedIcon, LocateIcon } from "lucide-react"
import { useLandingTrack } from "@/components/landing/landing-analytics"
import { trackHeroEvent } from "@/lib/analytics/track"
import {
  createCustomiseEventLogger,
  type CustomiseEvent,
} from "@/lib/analytics/customise-events"
import {
  draftForStationPick,
  draftWithLayout,
  layoutForPickedModes,
  WALK_METERS,
  nearbyModesForLayout,
  panelHasTarget,
  panelShown,
  placePanel as layoutPlacePanel,
  placeOnBoard as layoutPlaceOnBoard,
  setPanelColumn as layoutSetPanelColumn,
  setPanelHeight as layoutSetPanelHeight,
  setPanelOn as layoutSetPanelOn,
  toggleSoloPanel,
  withoutLayoutSettings,
  applyLayoutToConfig,
} from "@/lib/tfl/board-customise"
import { readExposedHeroVariant } from "@/lib/landing/hero-client"
import {
  parseBusStopIds,
  serializeBusStopIds,
} from "@/lib/tfl/board-bus-stops"
import {
  customiseSelectionReducer,
  EMPTY_SELECTION,
  withRoutes,
  type CustomiseSelection,
  type StopRoutes,
} from "@/lib/tfl/customise-selection"
import type { AnalyticsContext } from "@/lib/analytics/context"
import { defaultAnalyticsContext } from "@/lib/analytics/context"
import { elapsedSinceExposureMs } from "@/lib/landing/timing"
import {
  lookupBoardStationLineGroups,
  lookupBoardStationLines,
  type BoardStationLinesIndex,
} from "@/lib/tfl/board-station-lines"
import { addMyStationsLine, removeMyStationsLine, reorderMyStationsLines, myStationsList, isMyStationsDefault, allLinesList, boardTrainsStationLines, stationStatusLines, stationStatusOrder, statusConfigFromLists } from "@/lib/tfl/board-status-order"
import { clearSavedStatusOrder, readSavedStatusOrder, saveStatusOrder } from "@/lib/tfl/board-status-preference"
import {
  lookupBoardStationName,
  resolveBoardStopNameOverride,
  type BoardStationNamesIndex,
  type BoardStationSearchItem,
} from "@/lib/tfl/board-station-names"
import {
  getBoardNearbyPlaces,
  getBoardNearbyPlacesForStop,
} from "@/lib/tfl/board-nearby-action"
import {
  applyNearbyIds,
  createNearbyFillTracker,
  nearbyFillKey,
} from "@/lib/tfl/board-nearby-fill"
import {
  LOCATE_HELP,
  LOCATE_WATCHDOG_MS,
  locateFailureAction,
  locateFailureFromGeolocation,
  locateFailureSentence,
  locatePlatform,
  type LocateFailure,
} from "@/lib/tfl/board-locate"
import {
  formatBikePointId,
  type BoardPanelKind,
} from "@/lib/tfl/board-panels"
import {
  BOARD_STATUS_CORE_LINE_IDS,
} from "@/lib/tfl/board-settings"
import {
  completeBoardStage,
  createBoardSetupDraft,
  detectScreenProfile,
  draftFromBoardConfig,
  leftoverBoardConfig,
  markBoardSetupCompleted,
  markBoardSetupStarted,
  boardSetupDraftToV2,
  readStoredBoardSetupDraft,
  BOARD_SETUP_DRAFT_STORAGE_KEY,
  BOARD_SETUP_DRAFT_V1_STORAGE_KEY,
  type BoardScreenProfile,
  type BoardSetupDraft,
  type BoardCustomiseLayout,
  type BoardSetupStage,
} from "@/lib/tfl/board-setup-state"
import {
  DEFAULT_BOARD_CONFIG,
  buildBoardHref,
  hashHasBoardConfig,
  parseBoardConfig,
  dropUnknownStations,
  resolveHubStations,
  type BoardConfig,
} from "@/lib/tfl/board-url-state"
import { HOME_RAIL_STOP } from "@/lib/tfl/home-arrivals-stops"
import type { ExplorerTubeRailPoint } from "@/lib/tfl/explorer/common"
import { cn } from "@/lib/utils"
import { useDeploySkewGuard } from "@/hooks/use-deploy-skew-guard"
import {
  boardStationIds,
  draftWithStationPlaced,
  draftWithStationToggled,
} from "@/lib/tfl/board-trains-stations"
import {
  riverPierIds,
  serializeRiverPierIds,
  toggleRiverPier,
} from "@/lib/tfl/river-piers"

const subscribe = () => () => undefined
const getOrigin = () => window.location.origin
const getServerOrigin = () => ""

const EXAMPLE_STOP = HOME_RAIL_STOP

const persistDraft = (draft: BoardSetupDraft) => {
  try {
    window.localStorage.setItem(
      BOARD_SETUP_DRAFT_STORAGE_KEY,
      JSON.stringify(boardSetupDraftToV2(draft))
    )
  } catch {
    // Soft-fail — setup must still work.
  }
}

const readStored = (key: string): unknown => {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null") as unknown
  } catch {
    return null
  }
}

const readDraft = (): BoardSetupDraft | null =>
  readStoredBoardSetupDraft(
    readStored(BOARD_SETUP_DRAFT_STORAGE_KEY),
    readStored(BOARD_SETUP_DRAFT_V1_STORAGE_KEY)
  )


const extraStatusLineIdsForServing = (servingIds: readonly string[]) =>
  BOARD_STATUS_CORE_LINE_IDS.filter((id) => !servingIds.includes(id))


const configFromDraft = (draft: BoardSetupDraft): BoardConfig => {
  const config = configFromDraftSlots(draft)
  return draft.layout && !draft.continueWithoutStop
    ? applyLayoutToConfig(config, draft.layout)
    : config
}

/** Test buffer and dev console for Customise events; analytics only sees split visits. */
const localCustomiseEvent = (event: CustomiseEvent) => {
  const target = window as Window & {
    __boardCustomiseEvents?: CustomiseEvent[]
  }
  target.__boardCustomiseEvents = [
    ...(target.__boardCustomiseEvents ?? []),
    event,
  ]
  if (process.env.NODE_ENV !== "production") console.debug("[customise]", event)
}

const configFromDraftSlots = (draft: BoardSetupDraft): BoardConfig => {
  if (draft.continueWithoutStop) {
    return {
      ...DEFAULT_BOARD_CONFIG,
      behaviour: DEFAULT_BOARD_CONFIG.behaviour,
      slots: { p1: ["status"], p2: [] },
      status: {},
    }
  }

  const stop = draft.stopId ?? EXAMPLE_STOP.id
  const p1: Array<"rail" | "bus" | "cycle" | "river"> = ["rail", "bus"]
  const includeCycle = draft.nearbyModes.includes("cycle")
  const includeRiver = draft.nearbyModes.includes("river")
  if (includeCycle) p1.push("cycle")
  if (includeRiver) p1.push("river")

  return {
    ...DEFAULT_BOARD_CONFIG,
    stop,
    stopName: draft.stopName ?? undefined,
    behaviour: DEFAULT_BOARD_CONFIG.behaviour,
    slots: { p1, p2: ["status"] },
    arrivals: {
      lineOrder: draft.lineIds.length > 0 ? draft.lineIds : undefined,
      ...(draft.stopId && draft.moreStopIds.length > 0
        ? { moreStops: draft.moreStopIds }
        : {}),
    },
    bus: {
      stop: draft.busStopId ?? undefined,
      ...(Object.keys(draft.busStopRoutes).length > 0
        ? { stopRoutes: draft.busStopRoutes }
        : {}),
    },
    river: includeRiver ? { stop: draft.riverStopId ?? undefined } : {},
    cycle: includeCycle ? { docks: draft.cycleDockIds } : {},
    status: {},
  }
}

const mergeBoardConfig = (
  base: BoardConfig,
  extra: Partial<BoardConfig>
): BoardConfig => ({
  ...base,
  ...extra,
  slots: extra.slots ?? base.slots,
  arrivals: { ...base.arrivals, ...extra.arrivals },
  bus: { ...base.bus, ...extra.bus },
  river: { ...base.river, ...extra.river },
  cycle: { ...base.cycle, ...extra.cycle },
  status: { ...base.status, ...extra.status },
})



type BoardStagedBuilderProps = {
  stationLines: BoardStationLinesIndex
  stationNames: BoardStationNamesIndex
  stations: readonly BoardStationSearchItem[]
  /** The homepage search's stations, for the Customise editors. */
  searchStations?: readonly ExplorerTubeRailPoint[]
  hubStationIds?: Readonly<Record<string, string>>
  analyticsContext?: AnalyticsContext
}

const NO_SEARCH_STATIONS: readonly ExplorerTubeRailPoint[] = []
const NO_HUBS: Readonly<Record<string, string>> = {}

export const BoardStagedBuilder = ({
  stationLines,
  stationNames,
  stations,
  searchStations = NO_SEARCH_STATIONS,
  hubStationIds = NO_HUBS,
  analyticsContext = defaultAnalyticsContext("room"),
}: BoardStagedBuilderProps) => {
  const track = useLandingTrack(analyticsContext)
  useDeploySkewGuard()
  const [draft, setDraft] = useState<BoardSetupDraft>(createBoardSetupDraft)
  const [ready, setReady] = useState(false)
  const [locateBusy, setLocateBusy] = useState(false)
  const [locateFailure, setLocateFailure] = useState<LocateFailure | null>(null)
  const [locateHelpOpen, setLocateHelpOpen] = useState(false)
  const [locatedStopId, setLocatedStopId] = useState<string | null>(null)
  const locateRunRef = useRef(0)
  const locateWatchdogRef = useRef(0)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [advancedConfig, setAdvancedConfig] = useState<Partial<BoardConfig>>(
    {}
  )
  const searchWrapRef = useRef<HTMLDivElement | null>(null)
  const lastAnnounce = useRef("")
  const [nearbyFill] = useState(createNearbyFillTracker)
  const [nearbyDoneKey, setNearbyDoneKey] = useState<string | null>(null)
  const [editing, setEditing] = useState<BoardPanelKind | null>(null)
  const [busAdding, setBusAdding] = useState(false)
  // Routes of bus stops taken off in this visit; not stored.
  const [removedBusRoutes, setRemovedBusRoutes] = useState<StopRoutes>({})

  const focusSearch = () => {
    window.requestAnimationFrame(() => {
      searchWrapRef.current?.querySelector("input")?.focus()
    })
  }

  useEffect(() => {
    const nextDetected = detectScreenProfile(
      window.innerWidth,
      window.innerHeight
    )
    const newId =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : "draft-local"
    const hash = window.location.hash
    const imported =
      hashHasBoardConfig(hash)
        ? dropUnknownStations(
            resolveHubStations(parseBoardConfig(hash), hubStationIds),
            stationNames
          )
        : null
    const importedDraft = imported
      ? draftFromBoardConfig(imported, {
          id: newId,
          screenProfile: nextDetected.profile,
          stationLines,
        })
      : null
    const stored = importedDraft ? null : readDraft()
    const initial = importedDraft ?? stored ?? createBoardSetupDraft(newId)
    const next = !stored && initial.statusAllLines === null
      ? { ...initial, statusAllLines: readSavedStatusOrder() }
      : initial
    const frame = window.requestAnimationFrame(() => {
      const desktop = window.innerWidth >= 1024
      if (imported && importedDraft) {
        // Clear the hash only once applied, so a re-run effect can still import it.
        persistDraft(next)
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${window.location.search}`
        )
        setAdvancedConfig(leftoverBoardConfig(imported))
        setAdvancedOpen(true)
      }
      setDraft({
        ...next,
        screenProfile: next.screenProfile ?? nextDetected.profile,
        stage: next.stage === 1 && desktop ? 2 : next.stage,
      })
      setReady(true)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [hubStationIds, stationNames, stationLines])

  useEffect(() => {
    if (!ready) return
    persistDraft(draft)
  }, [draft, ready])

  // An older link with #key= keeps working: save that key on this browser
  // (validated first) so the preview and later boards use it.
  const importedKey = advancedConfig.key?.trim()
  const { save: saveKey } = useUserTflCredentials()
  useEffect(() => {
    if (importedKey) void saveKey(importedKey, "local")
  }, [importedKey, saveKey])

  useEffect(() => () => window.clearTimeout(locateWatchdogRef.current), [])

  const updateDraft = (
    next: BoardSetupDraft | ((current: BoardSetupDraft) => BoardSetupDraft)
  ) => {
    setDraft((current) =>
      typeof next === "function" ? next(current) : next
    )
  }

  useEffect(() => {
    if (!ready) return
    const key = nearbyFillKey(draft, EXAMPLE_STOP.id)
    if (!nearbyFill.claim(key)) return
    const stopId = draft.stopId ?? EXAMPLE_STOP.id
    void getBoardNearbyPlacesForStop(stopId).then((result) => {
      setNearbyDoneKey(key)
      if (!result.ok) {
        nearbyFill.reset()
        return
      }
      updateDraft((current) =>
        applyNearbyIds(current, stopId, EXAMPLE_STOP.id, result)
      )
    })
  }, [draft, nearbyFill, ready])

  const startIfNeeded = (current: BoardSetupDraft) => {
    if (current.setupStarted) return current
    track("board_setup_started", {
      stage: current.stage,
      screenProfile: current.screenProfile ?? undefined,
      time_to_setup_start_ms: elapsedSinceExposureMs(),
    })
    return markBoardSetupStarted(current)
  }

  const finishStage = (stage: BoardSetupStage) => {
    updateDraft((current) => {
      const started = startIfNeeded(current)
      const completed = completeBoardStage(started, stage)
      track("board_stage_completed", {
        stage,
        screenProfile: completed.screenProfile ?? undefined,
        locationUsed: completed.locationUsed,
        stopSelected: Boolean(completed.stopId) && !completed.continueWithoutStop,
        modesCount:
          completed.lineIds.length +
          completed.nearbyModes.length +
          completed.statusLineIds.length,
        keyMode: completed.keyMode ?? undefined,
      })
      return completed
    })
  }

  const config = useMemo(() => {
    const base = mergeBoardConfig(
      configFromDraft(draft),
      draft.layout ? withoutLayoutSettings(advancedConfig) : advancedConfig
    )
    return { ...base, status: { ...base.status, ...statusConfigFromLists(
      draft.statusTab, draft.statusStations, draft.statusAllLines,
      boardTrainsStationLines(base, stationLines)
    ) } }
  }, [advancedConfig, draft, stationLines])
  const servingLines = lookupBoardStationLines(stationLines, config.stop) ?? []
  const lineGroups = lookupBoardStationLineGroups(config.stop)
  const autoStopName = lookupBoardStationName(stationNames, config.stop)
  const origin = useSyncExternalStore(subscribe, getOrigin, getServerOrigin)

  const forUrl = useMemo(
    () => ({
      ...config,
      stop: config.stop?.trim() || undefined,
      stopName: resolveBoardStopNameOverride(config.stopName, autoStopName),
      key: undefined,
    }),
    [autoStopName, config]
  )
  const href = useMemo(() => buildBoardHref(forUrl), [forUrl])
  const absoluteUrl = origin ? `${origin}${href}` : href
  const shortSlug = useMemo(
    () =>
      encodeBoardShortSlug(forUrl, (id) =>
        lookupBoardStationName(stationNames, id)
      ),
    [forUrl, stationNames]
  )
  const announce = draft.continueWithoutStop
    ? "Network status"
    : (draft.stopName ?? autoStopName ?? "")

  useEffect(() => {
    if (announce === lastAnnounce.current) return
    lastAnnounce.current = announce
  }, [announce])

  const completeSetup = useCallback((reason: "open" | "copy" | "qr") => {
    void reason
    updateDraft((current) => {
      const { draft: next, firstCompletion } = markBoardSetupCompleted(current)
      if (firstCompletion) {
        track("board_setup_completed", {
          stage: 5,
          screenProfile: next.screenProfile ?? undefined,
          locationUsed: next.locationUsed,
          stopSelected: Boolean(next.stopId) && !next.continueWithoutStop,
          keyMode: next.keyMode ?? undefined,
        })
        // Hero test conversion. The cookie only exists for visitors who saw
        // a counted hero, so direct and `?hero=` visits send nothing.
        const heroVariant = readExposedHeroVariant()
        if (heroVariant) trackHeroEvent("board_made", heroVariant)
      }
      return next
    })
  }, [track])

  const failLocate = (failure: LocateFailure) => {
    window.clearTimeout(locateWatchdogRef.current)
    locateRunRef.current += 1
    setLocateBusy(false)
    setLocateFailure(failure)
    setLocatedStopId(null)
    updateDraft((current) => {
      if (current.stopId || current.continueWithoutStop) return current
      const lineIds = (
        lookupBoardStationLines(stationLines, HOME_RAIL_STOP.id) ?? []
      ).map((line) => line.lineId)
      return startIfNeeded({
        ...current,
        stopId: HOME_RAIL_STOP.id,
        stopName: HOME_RAIL_STOP.name,
        lineIds: current.lineIds.length > 0 ? current.lineIds : lineIds,
      })
    })
  }

  const handleLocate = () => {
    setLocateHelpOpen(false)
    if (!window.isSecureContext) {
      failLocate("insecure")
      return
    }
    if (!navigator.geolocation) {
      failLocate("unsupported")
      return
    }
    window.clearTimeout(locateWatchdogRef.current)
    const run = ++locateRunRef.current
    const stale = () => locateRunRef.current !== run
    setLocateBusy(true)
    setLocateFailure(null)
    locateWatchdogRef.current = window.setTimeout(
      () => failLocate("timeout"),
      LOCATE_WATCHDOG_MS
    )
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        if (stale()) return
        try {
          const result = await getBoardNearbyPlaces(
            position.coords.latitude,
            position.coords.longitude,
            "walk"
          )
          if (stale()) return
          if (!result.ok) {
            failLocate("lookup")
            return
          }
          const rail = result.rail
          if (!rail) {
            failLocate("no-station")
            return
          }
          window.clearTimeout(locateWatchdogRef.current)
          setLocateBusy(false)
          setLocatedStopId(rail.id)
          const lineIds = (
            lookupBoardStationLines(stationLines, rail.id) ?? []
          ).map((line) => line.lineId)
          // The modes come from what is within a short walk, not from the old board.
          const buses = (result.buses ?? []).map((stop) => stop.id)
          const inReach = new Set<BoardPanelKind>([
            ...(rail.meters <= WALK_METERS ? (["rail"] as const) : []),
            ...(buses.length > 0 || result.bus ? (["bus"] as const) : []),
            ...(result.river ? (["river"] as const) : []),
            ...(result.docks.length > 0 ? (["cycle"] as const) : []),
          ])
          updateDraft((current) => {
            const base = draftWithLayout(current, config)
            return startIfNeeded({
              ...base,
              locationUsed: true,
              continueWithoutStop: false,
              stopId: rail.id,
              moreStopIds: [],
              stopName: rail.name,
              lineIds: lineIds.length > 0 ? lineIds : current.lineIds,
              statusLineIds:
                lineIds.length > 0
                  ? extraStatusLineIdsForServing(lineIds)
                  : current.statusLineIds,
              busStopId:
                serializeBusStopIds(buses) ?? result.bus?.id ?? null,
              busStopsCustom: false,
              busStopRoutes: {},
              riverStopId: result.river?.id ?? null,
              cycleDockIds: result.docks,
              cycleDocksCustom: false,
              nearbyModes: (["bus", "river", "cycle"] as const).filter((mode) =>
                inReach.has(mode)
              ),
              layout: base.layout
                ? layoutForPickedModes(base.layout, inReach)
                : null,
            })
          })
        } catch {
          if (!stale()) failLocate("lookup")
        }
      },
      (error) => {
        if (stale()) return
        failLocate(
          locateFailureFromGeolocation(error.code, navigator.userAgent)
        )
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 30_000 }
    )
  }



  const handlePreviewMode = (profile: BoardScreenProfile) => {
    updateDraft((current) =>
      startIfNeeded({ ...current, screenProfile: profile })
    )
  }

  const previewProfile = draft.screenProfile
  const locateAction = locateFailure ? locateFailureAction(locateFailure) : null
  const located =
    !locateBusy &&
    !draft.continueWithoutStop &&
    locatedStopId != null &&
    locatedStopId === draft.stopId
  const selectedStopLabel = draft.continueWithoutStop
    ? "Network status"
    : (draft.stopName ?? autoStopName)
  const selectedStopContext = (() => {
    if (!draft.stopId || draft.continueWithoutStop) return ""
    const item = stations.find(
      (station) =>
        station.id === draft.stopId ||
        station.aliasIds.includes(draft.stopId ?? "")
    )
    return item?.context ? ` · ${item.context}` : ""
  })()

  const handleUnattended = (next: boolean) => {
    setAdvancedConfig((current) => ({
      ...current,
      behaviour: next ? "unattended" : "interactive",
    }))
  }

  const handleGlance = (next: boolean) => {
    setAdvancedConfig((current) => {
      const merged = { ...current }
      if (next) {
        merged.view = "glance"
        if (merged.arrivals?.rows !== undefined) {
          merged.arrivals = { ...merged.arrivals, rows: undefined }
        }
      } else {
        delete merged.view
      }
      return merged
    })
  }

  /** One station pick for every Customise surface. */
  const pickStation = (stop: string) => {
    const item = stations.find(
      (station) => station.id === stop || station.aliasIds.includes(stop)
    )
    nearbyFill.reset()
    updateDraft((current) => {
      const lineIds = (lookupBoardStationLines(stationLines, stop) ?? []).map(
        (line) => line.lineId
      )
      return startIfNeeded(
        draftForStationPick(current, {
          stopId: stop,
          stopName: item?.name ?? null,
          lineIds,
          extraStatusLineIds: extraStatusLineIdsForServing(lineIds),
        })
      )
    })
    if (stop) {
      finishStage(2)
      finishStage(3)
    }
  }

  /**
   * The station the Board shows. With no stop chosen it shows the demo station, so that
   * station counts as chosen: Customise names it, marks it, and adds to it.
   */
  const boardDraft: BoardSetupDraft =
    draft.stopId || draft.continueWithoutStop
      ? draft
      : {
          ...draft,
          stopId: EXAMPLE_STOP.id,
          stopName: draft.stopName ?? EXAMPLE_STOP.name,
        }

  /** Several stations (`a.more`): add or remove one; a first pick or the last removal is a plain pick. */
  const toggleStation = (stop: string) => {
    const linesOf = (id: string) =>
      (lookupBoardStationLines(stationLines, id) ?? []).map((line) => line.lineId)
    const nameOf = (id: string) =>
      stations.find((station) => station.id === id || station.aliasIds.includes(id))
        ?.name ?? null
    const next = draftWithStationToggled(boardDraft, stop, linesOf, nameOf)
    if (next) updateDraft(() => next)
    else pickStation(boardStationIds(boardDraft).includes(stop) ? "" : stop)
  }

  const placeStation = (stop: string, index: number) => {
    const nameOf = (id: string) =>
      stations.find((station) => station.id === id || station.aliasIds.includes(id))
        ?.name ?? null
    updateDraft((current) =>
      draftWithStationPlaced(
        current.stopId || current.continueWithoutStop
          ? current
          : { ...current, stopId: EXAMPLE_STOP.id },
        stop,
        index,
        nameOf
      )
    )
  }

  const customiseLog = useMemo(
    () =>
      createCustomiseEventLogger({
        local: localCustomiseEvent,
      }),
    []
  )

  const displayLayout: BoardCustomiseLayout = draft.layout ??
    draftWithLayout(draft, config).layout ?? {
      panels: [],
      heights: {},
      solo: null,
    }

  const editLayout = (
    edit: (layout: BoardCustomiseLayout) => BoardCustomiseLayout
  ) => {
    updateDraft((current) => {
      const base = draftWithLayout(current, config)
      const layout = edit(base.layout ?? displayLayout)
      return startIfNeeded({
        ...base,
        layout,
        nearbyModes: nearbyModesForLayout(base, layout),
      })
    })
  }

  const stationLineGroups = boardTrainsStationLines(config, stationLines)
  const statusStationLines = stationStatusLines(stationLineGroups)
  const myStationsLines = myStationsList(statusStationLines, draft.statusStations)
  const allLines = allLinesList(draft.statusAllLines, stationStatusOrder(stationLineGroups))
  const boardStation = searchStations.find(
    (point) =>
      point.id === config.stop ||
      point.aliasIds.includes(config.stop ?? "") ||
      point.arrivalsStopIds?.includes(config.stop ?? "")
  )
  const searchNear =
    boardStation?.lat != null && boardStation.lon != null
      ? { lat: boardStation.lat, lon: boardStation.lon }
      : undefined
  const nearbyKey = nearbyFillKey(draft, EXAMPLE_STOP.id)
  const panelTarget = (kind: BoardPanelKind): PanelTarget => {
    if (panelHasTarget(config, kind)) return "ready"
    if (kind === "rail" || kind === "status") return "none"
    return nearbyKey !== null && nearbyKey !== nearbyDoneKey
      ? "loading"
      : "none"
  }

  const busSelection: CustomiseSelection = {
    ids: parseBusStopIds(draft.busStopId),
    routes: draft.busStopRoutes,
    removedRoutes: removedBusRoutes,
  }
  const saveBusSelection = (selection: CustomiseSelection) => {
    setRemovedBusRoutes(selection.removedRoutes)
    updateDraft((current) =>
      startIfNeeded({
        ...current,
        busStopId: serializeBusStopIds(selection.ids) ?? null,
        busStopRoutes: selection.routes,
        busStopsCustom: true,
      })
    )
  }

  // River piers (`r.stop`, one or several): River boats is on the board while any pier is.
  const withRiverStop = (current: typeof draft, id: string | null) => {
    const base = draftWithLayout(current, config)
    const layout = id
      ? layoutSetPanelOn(base.layout ?? displayLayout, "river", true)
      : layoutSetPanelOn(base.layout ?? displayLayout, "river", false)
    return startIfNeeded({
      ...base,
      riverStopId: id,
      layout,
      nearbyModes: nearbyModesForLayout({ ...base, riverStopId: id }, layout),
    })
  }
  const controller: CustomiseController | null = {
          variant: "r",
          loaded: ready,
          log: customiseLog,
          href,
          stations,
          stopId: draft.stopId,
          stationName: selectedStopLabel ?? "your station",
          stationContext: selectedStopContext,
          servingLines,
          lineGroups,
          railLines: draft.lineIds,
          boardStopId: boardDraft.stopId,
          moreStopIds: draft.moreStopIds,
          toggleStation,
          pickStations: (stops) => {
            const linesOf = (id: string) =>
              (lookupBoardStationLines(stationLines, id) ?? []).map((line) => line.lineId)
            const nameOf = (id: string) =>
              stations.find((station) => station.id === id || station.aliasIds.includes(id))?.name ?? null
            updateDraft((current) => {
              let next = current.stopId || current.continueWithoutStop
                ? current
                : { ...current, stopId: EXAMPLE_STOP.id, stopName: current.stopName ?? EXAMPLE_STOP.name }
              for (const stop of stops) {
                if (boardStationIds(next).includes(stop)) continue
                next = draftWithStationToggled(next, stop, linesOf, nameOf) ?? startIfNeeded(
                  draftForStationPick(next, {
                    stopId: stop, stopName: nameOf(stop), lineIds: linesOf(stop),
                    extraStatusLineIds: extraStatusLineIdsForServing(linesOf(stop)),
                  })
                )
              }
              return next
            })
          },
          placeStation,
          pickStation: (stop) => {
            pickStation(stop)
            // Clearing the field also reports a change ("" first); count real picks only.
            if (stop && stop !== draft.stopId) {
              customiseLog("customise_station_changed")
            }
          },
          layout: displayLayout,
          panelTarget,
          setPanelOn: (kind, on) =>
            editLayout((layout) => layoutSetPanelOn(layout, kind, on)),
          toggleSolo: (kind) => {
            if (displayLayout.solo !== kind) customiseLog("customise_solo_used")
            editLayout((layout) => toggleSoloPanel(layout, kind))
          },
          setPanelColumn: (kind, column) =>
            editLayout((layout) => layoutSetPanelColumn(layout, kind, column)),
          placePanel: (kind, index) => {
            editLayout((layout) => layoutPlacePanel(layout, kind, index))
            customiseLog("customise_reorder_saved")
          },
          placeOnBoard: (kind, index) => {
            editLayout((layout) => layoutPlaceOnBoard(layout, kind, index))
            customiseLog("customise_reorder_saved")
          },
          editing,
          openEditor: (kind) => {
            setBusAdding(false)
            setEditing(kind)
          },
          busAdding,
          setBusAdding,
          busStops: parseBusStopIds(draft.busStopId),
          busStopsCustom: draft.busStopsCustom,
          toggleBusStop: (id) =>
            saveBusSelection(
              customiseSelectionReducer(busSelection, { type: "toggle", id })
            ),
          setBusStops: (ids) => {
            let selection = busSelection
            for (const id of selection.ids) {
              if (!ids.includes(id))
                selection = customiseSelectionReducer(selection, {
                  type: "remove",
                  id,
                })
            }
            for (const id of ids)
              selection = customiseSelectionReducer(selection, {
                type: "add",
                id,
              })
            saveBusSelection({ ...selection, ids })
          },
          resetBusStops: () => {
            nearbyFill.reset()
            // A stop chosen again after a reset still gets its routes back.
            setRemovedBusRoutes((current) => ({
              ...current,
              ...draft.busStopRoutes,
            }))
            updateDraft((current) => ({
              ...current,
              busStopId: null,
              busStopRoutes: {},
              busStopsCustom: false,
            }))
          },
          riverStopId: draft.riverStopId,
          setRiverStop: (id) =>
            updateDraft((current) => withRiverStop(current, id)),
          riverStops: riverPierIds(draft.riverStopId),
          setRiverStops: (ids) =>
            updateDraft((current) =>
              withRiverStop(current, serializeRiverPierIds(ids))
            ),
          toggleRiverStop: (pierId) =>
            updateDraft((current) =>
              withRiverStop(
                current,
                toggleRiverPier(current.riverStopId, pierId)
              )
            ),
          cycleDocks: draft.cycleDockIds,
          cycleDocksCustom: draft.cycleDocksCustom,
          setCycleDocks: (ids) =>
            updateDraft((current) =>
              startIfNeeded({
                ...current,
                cycleDockIds: [...new Set(ids)],
                cycleDocksCustom: true,
              })
            ),
          toggleCycleDock: (dockId) => {
            // A link may hold the dock as a bare number.
            const id =
              draft.cycleDockIds.find(
                (item) => formatBikePointId(item) === formatBikePointId(dockId)
              ) ?? dockId
            const { ids } = customiseSelectionReducer(
              { ...EMPTY_SELECTION, ids: draft.cycleDockIds },
              { type: "toggle", id }
            )
            updateDraft((current) =>
              startIfNeeded({
                ...current,
                cycleDockIds: [...ids],
                cycleDocksCustom: true,
              })
            )
            if (
              ids.length > draft.cycleDockIds.length &&
              !panelShown(displayLayout, "cycle")
            )
              editLayout((layout) => layoutSetPanelOn(layout, "cycle", true))
          },
          search: {
            stations: searchStations,
            hubStationIds,
            near: searchNear,
          },
          busStopRoutes: draft.busStopRoutes,
          setBusStopRoutes: (stopId, routes) =>
            updateDraft((current) => ({
              ...current,
              busStopRoutes: withRoutes(current.busStopRoutes, stopId, routes),
            })),
          setPanelHeight: (kind, height) =>
            editLayout((layout) => layoutSetPanelHeight(layout, kind, height)),
          setRailLines: (lineIds) => {
            const reordered =
              lineIds.length === draft.lineIds.length &&
              lineIds.some((id, index) => id !== draft.lineIds[index])
            updateDraft((current) => ({ ...current, lineIds: [...lineIds] }))
            if (reordered) customiseLog("customise_reorder_saved")
          },
          statusTab: draft.statusTab,
          setStatusTab: (statusTab) => updateDraft((current) => ({ ...current, statusTab })),
          statusStationLines,
          myStationsLines,
          myStationsAdded: draft.statusStations.added,
          myStationsAtDefault: isMyStationsDefault(statusStationLines, draft.statusStations),
          addMyStationsLine: (id) => updateDraft((current) => ({ ...current, statusStations: addMyStationsLine(current.statusStations, id) })),
          removeMyStationsLine: (id) => updateDraft((current) => ({ ...current, statusStations: removeMyStationsLine(current.statusStations, id, statusStationLines) })),
          setMyStationsOrder: (ids) => updateDraft((current) => ({ ...current, statusStations: reorderMyStationsLines(current.statusStations, ids) })),
          resetMyStations: () => updateDraft((current) => ({ ...current, statusStations: { added: [], removed: [], order: null } })),
          allLines,
          allLinesAtDefault: draft.statusAllLines === null,
          allLinesHidden: LINE_ORDER.filter((id) => !allLines.includes(id)),
          setAllLinesOrder: (ids) => {
            saveStatusOrder(ids)
            updateDraft((current) => ({ ...current, statusAllLines: [...ids] }))
          },
          removeAllLinesLine: (id) => {
            const ids = allLines.filter((line) => line !== id)
            saveStatusOrder(ids)
            updateDraft((current) => ({ ...current, statusAllLines: ids }))
          },
          showAllLinesLine: (id) => {
            const ids = [...allLines, id]
            saveStatusOrder(ids)
            updateDraft((current) => ({ ...current, statusAllLines: ids }))
          },
          resetAllLines: () => {
            clearSavedStatusOrder()
            updateDraft((current) => ({ ...current, statusAllLines: null }))
          },
          unattended: config.behaviour === "unattended",
          setUnattended: handleUnattended,
          glance: config.view === "glance",
          setGlance: handleGlance,
          done: () => {
            customiseLog("customise_done")
            setEditing(null)
            setBusAdding(false)
            setAdvancedOpen(false)
          },
        }

  const closeEditorSheet = () => {
    setBusAdding(false)
    setEditing(null)
  }

  return (
    <div className="space-y-4 md:flex md:flex-col">
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      <div
        className={cn(
          "mx-auto grid w-full max-w-md items-start gap-5",
          "grid-cols-1 [grid-template-areas:'loc'_'preview'_'share']",
          "md:max-w-none md:grid-cols-[minmax(16rem,22rem)_minmax(0,max-content)]",
          "md:items-stretch md:justify-center md:gap-8 md:[grid-template-areas:none]"
        )}
      >
        <div className="contents md:col-start-1 md:row-start-1 md:flex md:flex-col md:gap-5">
          <div className="[grid-area:loc] min-w-0 md:[grid-area:auto]">
            <div>
              <section
                aria-labelledby="board-location-heading"
                className="space-y-2"
              >
                <h2 id="board-location-heading" className="sr-only">
                  Stop
                </h2>
                <Button
                  type="button"
                  variant={located ? "secondary" : "outline"}
                  className="w-full"
                  onClick={handleLocate}
                  disabled={locateBusy}
                >
                  {located ? (
                    <LocateFixedIcon data-icon="inline-start" aria-hidden />
                  ) : (
                    <LocateIcon data-icon="inline-start" aria-hidden />
                  )}
                  {locateBusy
                    ? "Finding a stop…"
                    : located
                      ? `Near ${selectedStopLabel}`
                      : "Pick for me"}
                </Button>
                {locateFailure ? (
                  <p
                    className="text-sm text-balance text-muted-foreground"
                    role="status"
                  >
                    {locateFailureSentence(
                      locateFailure,
                      draft.stopId === HOME_RAIL_STOP.id
                        ? HOME_RAIL_STOP.name
                        : null,
                      locatePlatform(
                        navigator.userAgent,
                        navigator.maxTouchPoints
                      )
                    )}
                    {locateAction ? (
                      <>
                        {" "}
                        <button
                          type="button"
                          className="text-foreground underline underline-offset-4"
                          onClick={
                            locateAction === "help"
                              ? () => setLocateHelpOpen(true)
                              : handleLocate
                          }
                        >
                          {locateAction === "help" ? "How to fix" : "Try again"}
                        </button>
                      </>
                    ) : null}
                  </p>
                ) : null}
                <Dialog open={locateHelpOpen} onOpenChange={setLocateHelpOpen}>
                  <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                      <DialogTitle>Allow location</DialogTitle>
                      <DialogDescription>
                        {locateHelpOpen
                          ? LOCATE_HELP[
                              locatePlatform(
                                navigator.userAgent,
                                navigator.maxTouchPoints
                              )
                            ]
                          : null}
                      </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                      <Button type="button" onClick={handleLocate}>
                        Try again
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
                {draft.stopId || draft.continueWithoutStop ? (
                  <p className="text-sm text-foreground">
                    {selectedStopLabel}
                    {selectedStopContext}
                  </p>
                ) : null}
                <div className="flex justify-end">
                  <button
                    type="button"
                    className="relative inline-flex items-center gap-0.5 text-sm text-muted-foreground after:absolute after:-top-1 after:-right-2 after:-bottom-3 after:-left-2"
                    onClick={() => {
                      setEditing(null)
                      setBusAdding(false)
                      setAdvancedOpen((open) => !open)
                      if (!advancedOpen) {
                        focusSearch()
                      }
                    }}
                    aria-expanded={advancedOpen}
                  >
                    <span className="underline underline-offset-4">Customise</span>
                    <ChevronDownIcon
                      data-icon="inline-end"
                      className={cn(
                        "size-4 transition-transform",
                        advancedOpen && "rotate-180"
                      )}
                      aria-hidden
                    />
                  </button>
                </div>
                <OverviewSheet
                  open={advancedOpen}
                  title="Customise"
                  onClose={() => {
                    setEditing(null)
                    setBusAdding(false)
                    setAdvancedOpen(false)
                  }}
                >
                    {/* The part list stays on the page (a sheet on a phone); a part's editor opens over it. */}
                    <CustomiseShell
                      api={{ ...controller, editing: null, busAdding: false }}
                      label="Customise"
                      onOpenBoard={() => completeSetup("open")}
                    >
                      <CustomiseVariantR
                        api={{ ...controller, editing: null, busAdding: false }}
                      />
                    </CustomiseShell>
                    <EditorSheet
                      open={controller.editing != null}
                      title={
                        controller.editing
                          ? CUSTOMISE_PANEL_LABEL[controller.editing]
                          : "Customise"
                      }
                      onClose={closeEditorSheet}
                    >
                      <CustomiseShell
                        onDone={closeEditorSheet}
                        api={controller}
                        label="Customise"
                        onOpenBoard={() => completeSetup("open")}
                      >
                        <CustomiseVariantR api={controller} />
                      </CustomiseShell>
                    </EditorSheet>
                </OverviewSheet>
              </section>
            </div>
          </div>

          <div className="[grid-area:share] min-w-0 md:[grid-area:auto]">
            <BoardShareCard
              shortPath={shortSlug ? boardShortPath(shortSlug) : undefined}
              shareTitle={`${forUrl.stopName ?? autoStopName ?? "Live board"} · Board`}
              url={absoluteUrl}
              href={href}
              onOpen={() => completeSetup("open")}
              onCopy={() => completeSetup("copy")}
              onQrRendered={() => completeSetup("qr")}
            />
          </div>
        </div>

        <div className="[grid-area:preview] w-full min-w-0 md:col-start-2 md:row-start-1 md:min-h-full md:w-auto md:self-stretch md:[grid-area:auto]">
          <div className="flex w-full flex-col items-center gap-3 md:sticky md:top-[calc(var(--site-header-height)+1rem)]">
            <BoardPreview
              href={href}
              hydrated={ready}
              screenProfile={previewProfile}
            />
            <BoardPreviewModePills
              value={previewProfile}
              onChange={handlePreviewMode}
            />
            <BoardBuilderOverrides
              unattended={config.behaviour === "unattended"}
              onUnattendedChange={handleUnattended}
              glance={config.view === "glance"}
              onGlanceChange={handleGlance}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
