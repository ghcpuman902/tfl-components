"use client"

import { railRoundelPreset } from "@/lib/tfl/roundel-presets"

import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react"
import dynamic from "next/dynamic"
import { normalizeLineId } from "tfl-ts"
import { busSkeletonGroupCount, readStoredBusStop, writeLiveBusGroupCount } from "@/lib/tfl/board-bus-stop-storage"
import { readStoredRiverPierName, writeStoredRiverPierNames } from "@/lib/tfl/board-river-pier-storage"
import { prepareBusArrivals } from "@/lib/tfl/arrivals-prepare"
import { busStopDisplayName, tidyTowards } from "@/lib/tfl/display-name"
import { useBusStops } from "@/components/board/customise/use-bus-stops"
import { useRiverMapPiers } from "@/components/board/customise/use-editor-map-points"
import { ARRIVALS_RHYTHM_VARS } from "@/components/tfl/arrivals/arrivals-board-view"
import { BoardRateLimitScreen } from "@/components/board/board-rate-limit"
import { BoardGlanceArrivals } from "@/components/board/board-glance-arrivals"
import { BoardSharedStrip } from "@/components/board/board-shared-strip"
import { BoardViewFooter } from "@/components/board/board-view-footer"
import { BoardViewRecovery } from "@/components/board/board-view-recovery"
import {
  BoardViewDemoNotice,
  readDemoNoticeDismissed,
  writeDemoNoticeDismissed,
} from "@/components/board/board-view-demo-notice"
import { BusArrivalsBoard } from "@/components/tfl/arrivals/bus-arrivals-board"
import { RailArrivalsBoard } from "@/components/tfl/arrivals/rail-arrivals-board"
import { BoardMoreStation } from "@/components/board/board-more-stations"
import { RiverBusArrivalsBoard } from "@/components/tfl/arrivals/river-bus-arrivals-board"
import { arrivalsByPier, riverPierIds } from "@/lib/tfl/river-piers"
import {
  CycleHireDocksDisplay,
  CycleHireDocksDisplaySkeleton,
} from "@/components/tfl/cycle-hire/cycle-hire-docks"
import {
  TubeStatusBoard,
  TubeStatusBoardSkeleton,
} from "@/components/tfl/status/tube-status-board"
import {
  TubeStatusDisplay,
  TubeStatusDisplaySkeleton,
} from "@/components/tfl/status/tube-status-display"
import { TubeStatusStrip } from "@/components/tfl/status/tube-status-strip"
import { STATUS_POLL_MS, useBoardStatus } from "@/hooks/use-board-status"
import {
  ARRIVALS_POLL_MS,
  useDualPathArrivals,
} from "@/hooks/use-dual-path-arrivals"
import {
  BIKE_POLL_MS,
  useDualPathBikePoints,
} from "@/hooks/use-dual-path-bike-points"
import { useBoardDockEBikes } from "@/hooks/use-board-dock-ebikes"
import {
  boardSlotsInclude,
  resolveBoardSlots,
  type BoardPanelKind,
} from "@/lib/tfl/board-panels"
import {
  BOARD_PANEL_HEIGHTS_STORAGE_KEY,
  boardPanelHoldKey,
  parseBoardPanelHeights,
  planBoardPanelHold,
  rememberBoardPanelHeight,
  type BoardPanelHeights,
} from "@/lib/tfl/board-panel-hold"
import {
  resolveArrivalsProps,
  resolveStatusProps,
} from "@/lib/tfl/board-config-resolve"
import {
  arrivalsLineEmptyCopy,
  resolveArrivalsEmptyKind,
} from "@/lib/tfl/arrivals-empty"
import {
  lookupBoardArrivalsStopIds,
  type BoardArrivalsStopIdsIndex,
} from "@/lib/tfl/board-arrivals-stop-ids"
import {
  lookupBoardStationLineGroups,
  lookupBoardStationLines,
  lookupSharedTrackFamilies,
  lookupSharedTrackLineIds,
  type BoardStationLinesIndex,
} from "@/lib/tfl/board-station-lines"
import { boardStatusDetailLineIds, boardStatusLineOrder } from "@/lib/tfl/board-status-order"
import {
  lookupBoardStationName,
  resolveBoardStopNameOverride,
  type BoardStationNamesIndex,
} from "@/lib/tfl/board-station-names"
import {
  boardShortPath,
  encodeBoardShortSlug,
} from "@/lib/tfl/board-short-link"
import {
  boardTopCardParts,
  isSharedArrival,
  readSharedStripDismissed,
  writeSharedStripDismissed,
} from "@/lib/tfl/board-shared-arrival"
import { useUserTflCredentials } from "@/components/user-tfl-credentials-provider"
import { useBoardFullscreen } from "@/hooks/use-board-fullscreen"
import { useBoardHomeScreen } from "@/hooks/use-board-home-screen"
import { useBoardWakeLock } from "@/hooks/use-board-wake-lock"
import {
  DEPLOY_SKEW_TOASTER_ID,
  useDeploySkewGuard,
} from "@/hooks/use-deploy-skew-guard"
import { Toaster } from "@/components/ui/sonner"
import { useBusLayout } from "@/components/board/use-bus-layout"
import { boardGlanceGutterCss } from "@/lib/tfl/board-layout"
import { OXFORD_CIRCUS_ARRIVALS } from "@/lib/tfl/fixtures/arrivals-boards"
import { HOME_RAIL_STOP } from "@/lib/tfl/home-arrivals-stops"
import { BOARD_SETTINGS } from "@/lib/tfl/board-settings"
import {
  busArrivalsRequest,
  orderBusPanelRows,
  splitBusPanelRows,
  parseBusStopIds,
} from "@/lib/tfl/board-bus-stops"
import {
  readInstalledBoardRecord,
  writeInstalledBoardConfig,
} from "@/lib/tfl/board-installed-storage"
import {
  readHomeScreenOfferDismissed,
  shouldOfferBoardHomeScreenInstall,
  writeHomeScreenOfferDismissed,
} from "@/lib/tfl/board-home-screen"
import {
  isBoardReady,
  isUsableBoardConfig,
  boardFetchKey,
  feedHealth,
  visitorKeyRejected,
  withDemoBoardFallback,
} from "@/lib/tfl/board-view-resolve"
import {
  previewReadyMessage,
  readPreviewHashMessage,
} from "@/lib/tfl/board-preview-sync"
import {
  BOARD_PATH,
  BOARD_VIEW_PATH,
  boardHashFromConfig,
  normalizeBoardHash,
  parseBoardConfig,
  dropUnknownStations,
  resolveHubStations,
  type BoardConfig,
} from "@/lib/tfl/board-url-state"
import { withTidyNames } from "@/lib/tfl/display-name"

const subscribeStorageReady = () => () => {}
const storageReadyClient = () => true
const storageReadyServer = () => false

const readBoardPanelHeights = (): BoardPanelHeights => {
  try {
    const raw = window.localStorage.getItem(BOARD_PANEL_HEIGHTS_STORAGE_KEY)
    return raw ? parseBoardPanelHeights(JSON.parse(raw) as unknown) : {}
  } catch {
    return {}
  }
}

const writeBoardPanelHeights = (heights: BoardPanelHeights) => {
  try {
    window.localStorage.setItem(
      BOARD_PANEL_HEIGHTS_STORAGE_KEY,
      JSON.stringify(heights)
    )
  } catch {
    // Soft-fail: the board still works, it just cannot hold a height.
  }
}

const subscribeViewportWidth = (onChange: () => void) => {
  window.addEventListener("resize", onChange)
  return () => window.removeEventListener("resize", onChange)
}
const getViewportWidth = () => window.innerWidth
const getServerViewportWidth = () => 0

/**
 * Holds `minHeight` while its panel's first fetch is out, and reports the
 * panel's height once it has settled so the next load can hold it.
 */
const BoardHeldPanel = ({
  holdKey,
  minHeight,
  settled,
  onSettledHeight,
  children,
}: {
  holdKey: string
  minHeight: number | undefined
  settled: boolean
  onSettledHeight: (key: string, height: number) => void
  children: ReactNode
}) => {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const node = ref.current
    if (!settled || !node || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => {
      onSettledHeight(holdKey, node.getBoundingClientRect().height)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [holdKey, onSettledHeight, settled])
  return (
    <div
      ref={ref}
      className="min-w-0"
      style={minHeight ? { minHeight } : undefined}
    >
      {children}
    </div>
  )
}

const CycleHireDocksMap = dynamic(
  () =>
    import("@/components/tfl/cycle-hire/cycle-hire-docks").then(
      (mod) => mod.CycleHireDocksMap
    ),
  { ssr: false }
)

/** Same bound-columns arrangement as the rail arrivals docs demo. */
const BOUND_COLUMNS_CLASS_NAMES = {
  subgroups:
    "@min-[30rem]/arrivals-group:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @min-[30rem]/arrivals-group:gap-x-6",
} as const

/** Two-across bus routes (landscape default or `?busLayout=columns`). */
const BUS_COLUMNS_CLASS_NAMES = {
  groups:
    "@min-[30rem]/arrivals:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @min-[30rem]/arrivals:gap-x-6",
} as const

/** Half-tile — `gap-8` (32px) is off the 24px baseline. */
const BOARD_RHYTHM_GAP_CLASS = "gap-y-[calc(var(--arrivals-row)/2)]"

/**
 * Query this board's layout width, not the viewport. The landing iPad
 * scales a 1280px frame with CSS `transform`; media queries would still see
 * a phone and collapse to one column.
 */
const BOARD_SHELL_CONTAINER_CLASS = "@container/board"
const BOARD_SHELL_PADDING_CLASS = "p-4 @min-[48rem]/board:p-6"
const BOARD_TWO_COLUMN_CLASS = `grid min-w-0 grid-cols-1 items-start ${BOARD_RHYTHM_GAP_CLASS} @min-[48rem]/board:grid-cols-3 @min-[48rem]/board:gap-x-6`
const BOARD_ONE_COLUMN_CLASS = `grid min-w-0 grid-cols-1 items-start ${BOARD_RHYTHM_GAP_CLASS}`

const CycleHireMapSkeleton = ({ tiles }: { tiles: number }) => (
  <div
    className="w-full animate-pulse bg-muted"
    style={{
      ...ARRIVALS_RHYTHM_VARS,
      height: `calc(var(--arrivals-row) * ${tiles})`,
    }}
    aria-busy
    aria-label="Loading cycle hire map"
  />
)

const replaceHashIfNeeded = (nextHash: string) => {
  if (window.location.hash === nextHash) return
  const url = `${window.location.pathname}${window.location.search}${nextHash}`
  window.history.replaceState(window.history.state, "", url)
  // replaceState does not fire hashchange/popstate.
  for (const listener of boardHashListeners) listener()
}

const boardHashListeners = new Set<() => void>()

const subscribeToBoardHash = (onStoreChange: () => void) => {
  boardHashListeners.add(onStoreChange)
  window.addEventListener("hashchange", onStoreChange)
  window.addEventListener("popstate", onStoreChange)
  return () => {
    boardHashListeners.delete(onStoreChange)
    window.removeEventListener("hashchange", onStoreChange)
    window.removeEventListener("popstate", onStoreChange)
  }
}

const getBoardHash = () => window.location.hash
const getServerBoardHash = () => ""
const subscribeNoop = () => () => undefined
const getClientReady = () => true
const getServerReady = () => false
const getEmbedded = () =>
  window.self !== window.top ||
  new URLSearchParams(window.location.search).get("embed") === "1"
const getServerEmbedded = () => false

const NO_HUBS: Readonly<Record<string, string>> = {}

const useBoardConfigFromHash = (
  stationNames: BoardStationNamesIndex,
  hubStationIds: Readonly<Record<string, string>>,
  enabled: boolean
): { config: BoardConfig; ready: boolean } => {
  const hash = useSyncExternalStore(
    subscribeToBoardHash,
    getBoardHash,
    getServerBoardHash
  )
  const ready = useSyncExternalStore(
    subscribeNoop,
    getClientReady,
    getServerReady
  )

  const config = useMemo((): BoardConfig => {
    const parsed = dropUnknownStations(
      resolveHubStations(parseBoardConfig(hash), hubStationIds),
      stationNames
    )
    const autoName = lookupBoardStationName(stationNames, parsed.stop)
    const stopName = resolveBoardStopNameOverride(parsed.stopName, autoName)
    return { ...parsed, stopName }
  }, [hash, hubStationIds, stationNames])

  useEffect(() => {
    if (!enabled || window.parent === window) return
    // In the builder's preview frame the builder sends each change here: a
    // hash set from outside is undone by this frame's router (see
    // board-preview-sync). Say we are listening only once hydrated, after the
    // router's first history write, so the builder resends the latest hash.
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return
      if (event.origin !== window.location.origin) return
      const nextHash = readPreviewHashMessage(event.data)
      if (nextHash !== null) replaceHashIfNeeded(nextHash)
    }
    window.addEventListener("message", onMessage)
    window.parent.postMessage(previewReadyMessage(), window.location.origin)
    return () => window.removeEventListener("message", onMessage)
  }, [enabled])

  useEffect(() => {
    if (!enabled) return
    // Hydration uses getServerBoardHash (""). Always rewrite from the live
    // fragment — using the render snapshot would strip #stop=…&key=….
    const liveHash = window.location.hash
    const raw = parseBoardConfig(liveHash)
    // A hub id (`HUBKGX`) never stays in the address bar or a Share link:
    // write the station it resolves to instead.
    const parsed = resolveHubStations(raw, hubStationIds)
    const autoName = lookupBoardStationName(stationNames, parsed.stop)
    const stopName = resolveBoardStopNameOverride(parsed.stopName, autoName)
    const override: Partial<BoardConfig> =
      parsed === raw
        ? { stopName }
        : {
            stopName,
            stop: parsed.stop,
            arrivals: {
              ...parsed.arrivals,
              moreStops: parsed.arrivals.moreStops,
            },
          }
    replaceHashIfNeeded(normalizeBoardHash(liveHash, override))
  }, [enabled, hash, hubStationIds, stationNames])

  return { config, ready }
}

const NO_STOP_HINT =
  "Add a stop id to the URL to show live arrivals for one station."

const NO_BUS_HINT = "Choose a bus stop to show live bus arrivals."

const NO_RIVER_HINT = "Choose a pier to show live river arrivals."

const NO_CYCLE_HINT = "Choose cycle docks to show nearby bikes."

type BoardDisplayProps = {
  /** Server-built compact stop → serving lines index. */
  stationLines: BoardStationLinesIndex
  /** Server-built compact stop → display name index. */
  stationNames: BoardStationNamesIndex
  /** Server-built stop → hub sibling ids to poll for arrivals. */
  arrivalsStopIds: BoardArrivalsStopIdsIndex
  /**
   * Server-built hub id → station id, so a link naming a hub (`HUBKGX`)
   * shows and writes the station instead.
   */
  hubStationIds?: Readonly<Record<string, string>>
  /**
   * Inline preview (landing iPad). Ignores the page hash, fills the parent
   * box, and uses site demo data. Must not lock `document` scroll.
   */
  previewConfig?: BoardConfig
}

const applyStopName = (
  config: BoardConfig,
  stationNames: BoardStationNamesIndex,
  hubStationIds: Readonly<Record<string, string>>
): BoardConfig => {
  const parsed = resolveHubStations(config, hubStationIds)
  const autoName = lookupBoardStationName(stationNames, parsed.stop)
  const stopName = resolveBoardStopNameOverride(parsed.stopName, autoName)
  return { ...dropUnknownStations(parsed, stationNames), stopName }
}

/** Clear of a TV's overscan and a phone's home bar. */
const TOAST_OFFSET = { bottom: "calc(env(safe-area-inset-bottom, 0px) + 2rem)" }

export const BoardDisplay = ({
  stationLines,
  stationNames,
  arrivalsStopIds,
  hubStationIds = NO_HUBS,
  previewConfig,
}: BoardDisplayProps) => {
  const isPreview = previewConfig !== undefined
  useDeploySkewGuard(!isPreview)
  const { config: hashConfig, ready } = useBoardConfigFromHash(
    stationNames,
    hubStationIds,
    !isPreview
  )
  const { hydrated, getAppKey, save } = useUserTflCredentials()
  const frameEmbedded = useSyncExternalStore(
    subscribeNoop,
    getEmbedded,
    getServerEmbedded
  )
  const embedded = isPreview || frameEmbedded
  const {
    displayMode,
    fromHomeScreen,
    homeScreenPadding,
    jsFullscreenActive,
    platform,
    nativePromptAvailable,
    promptNativeInstall,
  } = useBoardHomeScreen()
  const busLayout = useBusLayout()
  const boardRootRef = useRef<HTMLDivElement>(null)

  const [, rereadInstalled] = useReducer((version: number) => version + 1, 0)
  // The stored hash is a string, so reading it every render keeps the parsed
  // config stable until the record actually changes.
  const installedHash = fromHomeScreen
    ? (readInstalledBoardRecord()?.hash ?? null)
    : null
  const installedConfig = useMemo(
    () =>
      installedHash
        ? applyStopName(
            parseBoardConfig(installedHash),
            stationNames,
            hubStationIds
          )
        : null,
    [hubStationIds, installedHash, stationNames]
  )

  const usableInstalled =
    fromHomeScreen && installedConfig && isUsableBoardConfig(installedConfig)
      ? installedConfig
      : null
  // A visitor with no stop gets the Oxford Circus demo; Home Screen launches recover instead.
  const demo =
    !isPreview &&
    !embedded &&
    !fromHomeScreen &&
    !isUsableBoardConfig(hashConfig)

  const config = useMemo(() => {
    if (previewConfig) {
      return applyStopName(previewConfig, stationNames, hubStationIds)
    }
    if (isUsableBoardConfig(hashConfig)) return hashConfig
    if (usableInstalled) {
      return {
        ...usableInstalled,
        key: hashConfig.key ?? usableInstalled.key,
      }
    }
    if (fromHomeScreen) return hashConfig
    return withDemoBoardFallback(hashConfig)
  }, [
    fromHomeScreen,
    hashConfig,
    hubStationIds,
    previewConfig,
    stationNames,
    usableInstalled,
  ])

  const surfaceReady = ready && hydrated
  const visitorKey = boardFetchKey(config.key, hydrated ? getAppKey() : null)
  // A visitor key TfL refuses (revoked, mistyped, over quota) must not blank
  // the board: drop it for this page and use the shared key instead.
  const [rejectedKey, setRejectedKey] = useState<string | null>(null)
  const appKey = visitorKey && visitorKey !== rejectedKey ? visitorKey : null
  const boardReady = surfaceReady && isBoardReady(config, null)
  const fullscreen = useBoardFullscreen(boardRootRef, {
    enabled: boardReady && !fromHomeScreen && !embedded,
  })

  const [awaitingFresh, setAwaitingFresh] = useState(false)
  const freshnessEpochRef = useRef<number | null>(null)

  // Explicit `view=glance` only — no viewport auto-detect.
  const isGlance = surfaceReady && config.view === "glance"
  const fillScreen =
    !isPreview &&
    (isGlance || frameEmbedded || fromHomeScreen || fullscreen.active)

  useBoardWakeLock({ enabled: boardReady && isGlance && !isPreview })

  useEffect(() => {
    if (!fromHomeScreen || !ready || !hydrated) return
    if (!isUsableBoardConfig(hashConfig)) return
    writeInstalledBoardConfig(hashConfig, Date.now())
    if (hashConfig.key) void save(hashConfig.key, "local")
  }, [fromHomeScreen, hashConfig, hydrated, ready, save])

  const handleRecoveredBoard = useCallback(
    (next: BoardConfig, key: string | null) => {
      writeInstalledBoardConfig(next, Date.now())
      if (key) void save(key, "local")
      replaceHashIfNeeded(
        boardHashFromConfig({ ...next, key: key ?? undefined })
      )
      rereadInstalled()
    },
    [save]
  )

  useEffect(() => {
    if (!fillScreen && !isGlance) return
    const html = document.documentElement
    const previousOverflow = html.style.overflow
    const hadEmbed = html.classList.contains("board-embed")
    const hadGlance = html.classList.contains("board-glance")
    html.style.overflow = "hidden"
    html.classList.add("board-embed")
    // Glance follows the device's light / dark setting like every other surface.
    if (isGlance) html.classList.add("board-glance")
    return () => {
      html.style.overflow = previousOverflow
      if (!hadEmbed) html.classList.remove("board-embed")
      if (isGlance && !hadGlance) html.classList.remove("board-glance")
    }
  }, [fillScreen, isGlance])

  const stopId = config.stop ?? ""
  // URL `stopName` is an override only. Otherwise the catalog paints the
  // heading immediately; the board infers from arrivals when that misses.
  const stopName =
    config.stopName?.trim() ||
    lookupBoardStationName(stationNames, stopId) ||
    undefined

  // Glance boards are next-trains only — never cram status / bus / cycle panels
  // into the same surface.
  const slots = useMemo(() => {
    if (isGlance) return { p1: ["rail" as const], p2: [] as const }
    return resolveBoardSlots(config.slots.p1, config.slots.p2)
  }, [config.slots.p1, config.slots.p2, isGlance])
  const showRail = boardSlotsInclude(slots, "rail")
  const showBus = !isGlance && boardSlotsInclude(slots, "bus")
  const showRiver = !isGlance && boardSlotsInclude(slots, "river")
  const showCycle = !isGlance && boardSlotsInclude(slots, "cycle")
  const showStatus = !isGlance && boardSlotsInclude(slots, "status")

  const status = useBoardStatus({
    appKey,
    enabled: boardReady && showStatus,
  })
  const pollStopIds = useMemo(
    () => lookupBoardArrivalsStopIds(arrivalsStopIds, stopId),
    [arrivalsStopIds, stopId]
  )
  const sharedTrackLineIds = useMemo(
    () => lookupSharedTrackLineIds(stopId),
    [stopId]
  )
  const sharedTrackFamilies = useMemo(
    () => lookupSharedTrackFamilies(stopId),
    [stopId]
  )
  const arrivals = useDualPathArrivals({
    stopPointId: boardReady && showRail ? stopId : "",
    stopPointIds: boardReady && showRail ? pollStopIds : [],
    appKeyOverride: boardReady ? appKey : null,
    sharedTrackLineIds: boardReady && showRail ? sharedTrackLineIds : undefined,
    sharedTrackFamilies:
      boardReady && showRail ? sharedTrackFamilies : undefined,
    siteScope: "board",
  })

  const busStopIds = useMemo(
    () => parseBusStopIds(config.bus.stop),
    [config.bus.stop]
  )
  const busStopId = busStopIds[0] ?? ""
  // The stop's own name and routes, for a header and a note when nothing is due.
  const { stops: busStopInfo } = useBusStops(busStopIds)
  const storageReady = useSyncExternalStore(subscribeStorageReady, storageReadyClient, storageReadyServer)
  // `r.stop`: one pier or several; each pier is its own board, in the chosen order.
  const riverStopIdsAsked = useMemo(
    () => riverPierIds(config.river.stop),
    [config.river.stop]
  )
  // The pier catalogue names every pier (even with nothing due) and drops ids it does not know.
  const { piers: riverCatalogue } = useRiverMapPiers(
    riverStopIdsAsked.length > 0
  )
  const riverStopIds = useMemo(
    () =>
      riverCatalogue.length > 0
        ? riverStopIdsAsked.filter((id) =>
            riverCatalogue.some((pier) => pier.id === id)
          )
        : riverStopIdsAsked,
    [riverStopIdsAsked, riverCatalogue]
  )
  useEffect(() => {
    writeStoredRiverPierNames(
      riverCatalogue.filter((pier) => riverStopIdsAsked.includes(pier.id))
    )
  }, [riverCatalogue, riverStopIdsAsked])
  // Live catalogue name first; the stored one only when the catalogue is not to hand.
  const riverPierName = (id: string) =>
    riverCatalogue.find((pier) => pier.id === id)?.name
  const riverStopId = riverStopIds[0] ?? ""
  const cycleDockIds = config.cycle.docks ?? []

  const busRequest = busArrivalsRequest(
    boardReady && showBus ? config.bus.stop : ""
  )
  const busArrivals = useDualPathArrivals({
    ...busRequest,
    appKeyOverride: boardReady ? appKey : null,
    siteScope: "board",
  })
  const riverArrivals = useDualPathArrivals({
    ...busArrivalsRequest(
      boardReady && showRiver ? riverStopIds.join(",") : ""
    ),
    appKeyOverride: boardReady ? appKey : null,
    siteScope: "board",
  })
  const cyclePoints = useDualPathBikePoints({
    dockIds: cycleDockIds,
    appKeyOverride: boardReady ? appKey : null,
    enabled: boardReady && showCycle,
    siteScope: "board",
  })
  // Display only: TfL's names can carry a space before a comma.
  const cycleDocksShown = useMemo(
    () => withTidyNames(cyclePoints.data),
    [cyclePoints.data]
  )
  const cycleEBikes = useBoardDockEBikes({
    docks: cycleDocksShown,
    enabled:
      boardReady &&
      showCycle &&
      (config.cycle.surface ?? BOARD_SETTINGS.cycleSurface.defaultValue) ===
        "display",
  })

  const keyRejected =
    appKey !== null &&
    visitorKeyRejected([
      {
        enabled: showRail,
        ...feedHealth(arrivals.data, arrivals.rateLimited, arrivals.fetchError),
      },
      {
        enabled: showBus,
        ...feedHealth(
          busArrivals.data,
          busArrivals.rateLimited,
          busArrivals.fetchError
        ),
      },
      {
        enabled: showRiver,
        ...feedHealth(
          riverArrivals.data,
          riverArrivals.rateLimited,
          riverArrivals.fetchError
        ),
      },
      {
        enabled: showCycle,
        ...feedHealth(
          cyclePoints.data,
          cyclePoints.rateLimited,
          cyclePoints.fetchError
        ),
      },
      {
        enabled: showStatus,
        ...feedHealth(status.data, status.rateLimited, status.error),
      },
    ])
  if (keyRejected && rejectedKey !== appKey) setRejectedKey(appKey)

  const { refresh: refreshArrivals } = arrivals
  const { refresh: refreshBus } = busArrivals
  const { refresh: refreshRiver } = riverArrivals
  const { refresh: refreshCycle } = cyclePoints
  const { refresh: refreshStatus } = status
  const handleRefresh = useCallback(() => {
    if (showRail) refreshArrivals()
    if (showBus) refreshBus()
    if (showRiver) refreshRiver()
    if (showCycle) refreshCycle()
    if (showStatus) refreshStatus()
  }, [
    refreshArrivals,
    refreshBus,
    refreshCycle,
    refreshRiver,
    refreshStatus,
    showBus,
    showCycle,
    showRail,
    showRiver,
    showStatus,
  ])

  const pollSources = useMemo(
    () => [
      {
        fetchedAt: arrivals.fetchedAt,
        pollMs: ARRIVALS_POLL_MS,
        enabled: boardReady && showRail,
      },
      {
        fetchedAt: busArrivals.fetchedAt,
        pollMs: ARRIVALS_POLL_MS,
        enabled: boardReady && showBus,
      },
      {
        fetchedAt: riverArrivals.fetchedAt,
        pollMs: ARRIVALS_POLL_MS,
        enabled: boardReady && showRiver,
      },
      {
        fetchedAt: cyclePoints.fetchedAt,
        pollMs: BIKE_POLL_MS,
        enabled: boardReady && showCycle,
      },
      {
        fetchedAt: status.fetchedAt,
        pollMs: STATUS_POLL_MS,
        enabled: boardReady && showStatus,
        polls: true,
      },
    ],
    [
      arrivals.fetchedAt,
      busArrivals.fetchedAt,
      boardReady,
      cyclePoints.fetchedAt,
      riverArrivals.fetchedAt,
      showBus,
      showCycle,
      showRail,
      showRiver,
      showStatus,
      status.fetchedAt,
    ]
  )

  const latestFetchedAt = useMemo(() => {
    let latest: number | null = null
    for (const source of pollSources) {
      if (!source.enabled || source.fetchedAt == null) continue
      if (latest == null || source.fetchedAt > latest) latest = source.fetchedAt
    }
    return latest
  }, [pollSources])

  const requestFreshData = useCallback(() => {
    freshnessEpochRef.current = latestFetchedAt
    setAwaitingFresh(true)
    handleRefresh()
  }, [handleRefresh, latestFetchedAt])

  useEffect(() => {
    if (!awaitingFresh) return
    if (latestFetchedAt == null) return
    if (
      freshnessEpochRef.current != null &&
      latestFetchedAt <= freshnessEpochRef.current
    ) {
      return
    }
    setAwaitingFresh(false)
    freshnessEpochRef.current = null
  }, [awaitingFresh, latestFetchedAt])

  useEffect(() => {
    if (!boardReady || isPreview) return
    const onVisibleAgain = () => {
      if (document.visibilityState !== "visible") return
      requestFreshData()
    }
    const onPageShow = (event: PageTransitionEvent) => {
      // bfcache restore — ordinary loads already fetch on mount.
      if (event.persisted) requestFreshData()
    }
    document.addEventListener("visibilitychange", onVisibleAgain)
    window.addEventListener("pageshow", onPageShow)
    return () => {
      document.removeEventListener("visibilitychange", onVisibleAgain)
      window.removeEventListener("pageshow", onPageShow)
    }
  }, [boardReady, isPreview, requestFreshData])

  const refreshing =
    (showRail && arrivals.loading) ||
    (showBus && busArrivals.loading) ||
    (showRiver && riverArrivals.loading) ||
    (showCycle && cyclePoints.loading) ||
    (showStatus && status.loading)

  const servingLines = useMemo(
    () => lookupBoardStationLines(stationLines, stopId),
    [stationLines, stopId]
  )
  const lineGroups = useMemo(
    () => lookupBoardStationLineGroups(stopId),
    [stopId]
  )
  const curatedPageSizeByLine = useMemo(() => {
    if (!lineGroups?.length) return undefined
    const map: Record<string, number> = {}
    for (const group of lineGroups) {
      if (typeof group.pageSize !== "number") continue
      for (const lineId of group.lines) {
        map[lineId] = group.pageSize
      }
    }
    return Object.keys(map).length > 0 ? map : undefined
  }, [lineGroups])

  // Through a failed poll the board holds the last loaded lines and directions.
  const railRows = arrivals.loadedData
  const dataLineIds = useMemo(() => {
    const ids = new Set<string>()
    for (const row of railRows) {
      if (row.lineId) ids.add(row.lineId)
    }
    return [...ids]
  }, [railRows])

  const arrivalsProps = useMemo(
    () => resolveArrivalsProps(config, servingLines, dataLineIds, lineGroups),
    [config, servingLines, dataLineIds, lineGroups]
  )
  const statusProps = useMemo(
    () =>
      ({ ...resolveStatusProps(config, servingLines?.map((line) => line.lineId)),
        detailLineIds: boardStatusDetailLineIds(config, stationLines, servingLines?.map((line) => line.lineId)) }),
    [config, stationLines, servingLines]
  )
  // Square wall displays page overflow instead of scrolling or swiping.
  const panelBehaviour = isGlance ? "unattended" : config.behaviour
  const unattended = panelBehaviour === "unattended"
  const pageSizeByLine = useMemo(() => {
    // A scalar `a.rows` broadcasts to every section — do not keep the
    // curated merge default (6) on top of that.
    if (arrivalsProps.pageSize !== undefined) {
      return arrivalsProps.pageSizeByLine
    }
    if (!curatedPageSizeByLine && !arrivalsProps.pageSizeByLine) {
      return undefined
    }
    return {
      ...curatedPageSizeByLine,
      ...arrivalsProps.pageSizeByLine,
    }
  }, [
    curatedPageSizeByLine,
    arrivalsProps.pageSize,
    arrivalsProps.pageSizeByLine,
  ])

  const arrivalsError = !boardReady
    ? null
    : !stopId
      ? NO_STOP_HINT
      : arrivals.fetchError
  const busError = !boardReady
    ? null
    : !busStopId
      ? NO_BUS_HINT
      : busArrivals.fetchError
  const riverError = !boardReady
    ? null
    : !riverStopId
      ? NO_RIVER_HINT
      : riverArrivals.fetchError
  const cycleError = !boardReady
    ? null
    : cycleDockIds.length === 0
      ? NO_CYCLE_HINT
      : cyclePoints.fetchError

  const offerInstall =
    !isPreview &&
    shouldOfferBoardHomeScreenInstall({
      path: BOARD_VIEW_PATH,
      behaviour: config.behaviour,
      embedded,
      displayMode,
      platform,
      nativePromptAvailable,
      fullscreenApiAvailable: fullscreen.available,
      jsFullscreenActive,
    })

  const [homeScreenTipClosed, setHomeScreenTipClosed] = useState(false)
  // The footer's Add to Home Screen brings the tip back, even after it was closed.
  const [homeScreenTipAsked, setHomeScreenTipAsked] = useState(false)
  const homeScreenTip =
    boardReady &&
    offerInstall &&
    platform === "ios" &&
    (homeScreenTipAsked ||
      (!homeScreenTipClosed && !readHomeScreenOfferDismissed()))

  const [demoNoticeDismissed, setDemoNoticeDismissed] = useState(false)
  const demoNoticeOpen =
    demo && boardReady && !demoNoticeDismissed && !readDemoNoticeDismissed()
  const handleDismissDemoNotice = useCallback(() => {
    writeDemoNoticeDismissed()
    setDemoNoticeDismissed(true)
  }, [])
  const demoSetupHref = `${BOARD_PATH}${boardHashFromConfig({
    ...hashConfig,
    key: undefined,
  })}`

  const editHref = `${BOARD_PATH}${boardHashFromConfig({
    ...config,
    key: undefined,
  })}`

  const shortSlug = useMemo(
    () =>
      demo
        ? null
        : encodeBoardShortSlug(config, (id) =>
            lookupBoardStationName(stationNames, id)
          ),
    [config, demo, stationNames]
  )
  const sharePath = shortSlug ? boardShortPath(shortSlug) : null
  const shareTitle = `${config.stopName ?? lookupBoardStationName(stationNames, config.stop) ?? "Live board"} · Board`

  const [sharedArrival, setSharedArrival] = useState(false)
  useEffect(() => {
    if (isPreview) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the URL once after hydration
    setSharedArrival(
      isSharedArrival(window.location.search) && !readSharedStripDismissed()
    )
  }, [isPreview])
  const topCardParts = boardTopCardParts({
    glance: isGlance,
    sharedArrival,
    homeScreenTip,
  })
  const handleDismissTopCard = () => {
    if (topCardParts?.shared) {
      writeSharedStripDismissed()
      setSharedArrival(false)
    }
    if (topCardParts?.homeScreen) {
      writeHomeScreenOfferDismissed()
      setHomeScreenTipClosed(true)
      setHomeScreenTipAsked(false)
    }
  }

  const railData = useMemo(() => {
    if (!config.arrivals.lineOrder?.length) return railRows
    const keep = new Set(
      (arrivalsProps.lines ?? []).map((line) => normalizeLineId(line.lineId))
    )
    for (const id of arrivalsProps.lineOrder ?? []) {
      keep.add(normalizeLineId(id))
    }
    return railRows.filter((row) => keep.has(normalizeLineId(row.lineId ?? "")))
  }, [
    railRows,
    arrivalsProps.lineOrder,
    arrivalsProps.lines,
    config.arrivals.lineOrder,
  ])

  // Glance builder iframe: mock Oxford Circus when live data is empty so
  // layout can be judged without a TfL key. Non-embed still shows the error.
  const glanceFixtureFallback =
    isGlance &&
    embedded &&
    railData.length === 0 &&
    stopId === HOME_RAIL_STOP.id &&
    !arrivals.loading
  const glanceRailData = glanceFixtureFallback
    ? OXFORD_CIRCUS_ARRIVALS
    : railData
  const glanceRailError = glanceFixtureFallback ? null : arrivalsError
  // Across the room, few trains: an explicit one- or two-row `a.rows` on a glance board.
  const glanceRows = config.arrivals.rows
  const glanceRoom =
    isGlance &&
    typeof glanceRows === "number" &&
    glanceRows > 0 &&
    glanceRows <= 2

  const railEmpty = useMemo(() => {
    if (!arrivals.fetchedAt || arrivals.fetchError) {
      return { kind: "empty" as const }
    }
    return (
      resolveArrivalsEmptyKind({
        rowCount: railData.length,
        hasError: Boolean(arrivals.fetchError),
        domain: "rail",
        nowMs: arrivals.fetchedAt,
        lineIds: servingLines?.map((line) => line.lineId),
        lineStatus: status.data,
        stopPointId: stopId || undefined,
      }) ?? { kind: "empty" as const }
    )
  }, [
    arrivals.fetchError,
    arrivals.fetchedAt,
    railData.length,
    servingLines,
    status.data,
    stopId,
  ])

  // Route sections in the editor's order: by `b.stop`, each stop's routes as dragged.
  const busData = useMemo(
    () =>
      orderBusPanelRows(busArrivals.data, busStopIds, config.bus.stopRoutes),
    [busArrivals.data, busStopIds, config.bus.stopRoutes]
  )
  const busCards = useMemo(
    () => splitBusPanelRows(busArrivals.data, busStopIds, config.bus.stopRoutes),
    [busArrivals.data, busStopIds, config.bus.stopRoutes]
  )

  useEffect(() => {
    if (!boardReady || !showBus || busArrivals.loading || busError || !busArrivals.fetchedAt) return
    for (const { id, rows } of busCards) {
      const count = prepareBusArrivals({ data: rows, groupBy: "route", groupSortBy: "source", now: busArrivals.fetchedAt }).groups.length
      writeLiveBusGroupCount(id, count, true)
    }
  }, [boardReady, showBus, busArrivals.loading, busArrivals.fetchedAt, busError, busCards, busStopInfo])

  // The shared URL determines the order on every display.
  const statusLineOrder = useMemo(
    () => boardStatusLineOrder(config, stationLines),
    [config, stationLines]
  )

  const statusData = useMemo(() => {
    if (!statusLineOrder.length || config.status.overview !== "selection") {
      return status.data
    }
    const keep = new Set(statusLineOrder.map((id) => normalizeLineId(id)))
    return status.data.filter((line) =>
      keep.has(normalizeLineId(line.id ?? ""))
    )
  }, [status.data, statusLineOrder, config.status.overview])

  const twoColumns = !isGlance && slots.p1.length > 0 && slots.p2.length > 0

  // Panel height hold: see lib/tfl/board-panel-hold.ts.
  // Panels only render after hydration, so reading storage here is safe.
  const [panelHeights, setPanelHeights] = useState<BoardPanelHeights>(() =>
    typeof window === "undefined" ? {} : readBoardPanelHeights()
  )
  const viewportWidth = useSyncExternalStore(
    subscribeViewportWidth,
    getViewportWidth,
    getServerViewportWidth
  )
  const holdLayout = `${slots.p1.join(",")}|${slots.p2.join(",")}|${busLayout}|${config.arrivals.rows ?? ""}|${config.bus.rows ?? ""}|${config.river.rows ?? ""}|${config.cycle.tiles ?? ""}|${config.status.tiles ?? ""}`
  const panelSource: Record<BoardPanelKind, string> = {
    rail: stopId,
    bus: busStopIds.join(","),
    river: riverStopIds.join(","),
    cycle: (config.cycle.docks ?? []).join(","),
    status: (config.status.lines ?? []).join(","),
  }
  const panelLive: Record<
    BoardPanelKind,
    { loading: boolean; count: number; error: unknown; fetchedAt: unknown }
  > = {
    rail: {
      loading: arrivals.loading,
      count: railData.length,
      error: arrivalsError,
      fetchedAt: arrivals.fetchedAt,
    },
    bus: {
      loading: busArrivals.loading,
      count: busData.length,
      error: busError,
      fetchedAt: busArrivals.fetchedAt,
    },
    river: {
      loading: riverArrivals.loading,
      count: riverArrivals.data.length,
      error: riverError,
      fetchedAt: riverArrivals.fetchedAt,
    },
    cycle: {
      loading: cyclePoints.loading,
      count: cyclePoints.data.length,
      error: cycleError,
      fetchedAt: cyclePoints.fetchedAt,
    },
    status: {
      loading: status.loading,
      count: status.data.length,
      error: status.error,
      fetchedAt: status.fetchedAt,
    },
  }
  const holdKeyFor = (kind: BoardPanelKind) =>
    boardPanelHoldKey(kind, `${panelSource[kind]}|${holdLayout}`, viewportWidth)
  // First fetch only: a refresh with data (or after an empty answer) never waits.
  const panelPending = (kind: BoardPanelKind) => {
    const live = panelLive[kind]
    return (
      live.loading && live.fetchedAt == null && live.count === 0 && !live.error
    )
  }
  const holdPlan = new Map(
    planBoardPanelHold(
      [...slots.p1, ...slots.p2].map((kind) => ({
        kind,
        pending: panelPending(kind),
        held: viewportWidth > 0 ? panelHeights[holdKeyFor(kind)] : undefined,
      }))
    ).map((plan) => [plan.kind, plan])
  )
  const firstWaiting = [...slots.p1, ...slots.p2].find(
    (kind) => holdPlan.get(kind)?.waiting
  )
  const rememberPanelHeight = useCallback((key: string, height: number) => {
    setPanelHeights((current) => {
      const next = rememberBoardPanelHeight(current, key, height)
      if (next !== current) writeBoardPanelHeights(next)
      return next
    })
  }, [])

  const renderPanel = (kind: BoardPanelKind) => {
    if (kind === "rail") {
      if (isGlance) {
        return (
          <BoardGlanceArrivals
            roundel={railRoundelPreset((servingLines ?? []).map((line) => line.modeName))}
            stopName={stopName}
            stopPointId={stopId || undefined}
            headingLevel={2}
            data={glanceRailData}
            now={
              glanceFixtureFallback
                ? undefined
                : (arrivals.fetchedAt ?? undefined)
            }
            priority={config.arrivals.priority}
            lineOrder={config.arrivals.lineOrder}
            pair={config.arrivals.pair}
            interactive={config.behaviour !== "unattended"}
            room={glanceRoom}
            loading={arrivals.loading && !glanceFixtureFallback}
            error={glanceRailError}
            emptyKind={railEmpty.kind}
            emptyMessage={arrivalsLineEmptyCopy(railEmpty)}
            className="min-h-0 flex-1"
          />
        )
      }
      const first = (
        <RailArrivalsBoard
          roundel={railRoundelPreset((servingLines ?? []).map((line) => line.modeName))}
          stopName={stopName}
          stopPointId={stopId || undefined}
          headingLevel={2}
          data={railData}
          now={arrivals.fetchedAt ?? undefined}
          lineStatus={status.data}
          lines={arrivalsProps.lines}
          lineGroups={lineGroups}
          lineOrder={arrivalsProps.lineOrder}
          pageSize={arrivalsProps.pageSize}
          pageSizeByLine={pageSizeByLine}
          behaviour={panelBehaviour}
          pinFirst={arrivalsProps.pinFirst}
          startDelayMs={unattended ? 0 : undefined}
          loading={arrivals.loading}
          error={arrivalsError}
          onRetry={stopId ? refreshArrivals : undefined}
          emptyKind={railEmpty.kind}
          emptyMessage={arrivalsLineEmptyCopy(railEmpty)}
          classNames={BOUND_COLUMNS_CLASS_NAMES}
        />
      )
      // Several stations (`a.more`): one Trains section per station, in order.
      const more = stopId ? (config.arrivals.moreStops ?? []) : []
      if (more.length === 0) return first
      return (
        <div className={`grid min-w-0 ${BOARD_RHYTHM_GAP_CLASS}`}>
          {first}
          {more.map((id) => (
            <BoardMoreStation
              key={id}
              stopId={id}
              config={config}
              enabled={boardReady && showRail}
              appKey={boardReady ? appKey : null}
              stationLines={stationLines}
              stationNames={stationNames}
              arrivalsStopIds={arrivalsStopIds}
              look={{
                lineStatus: status.data,
                behaviour: panelBehaviour,
                pinFirst: arrivalsProps.pinFirst,
                startDelayMs: unattended ? 0 : undefined,
                classNames: BOUND_COLUMNS_CLASS_NAMES,
                pageSize: arrivalsProps.pageSize,
                pageSizeByLine,
              }}
            />
          ))}
        </div>
      )
    }
    if (kind === "bus") {
      return (
        <div className="space-y-4">
          {busCards.map(({ id, rows }) => {
            const info = busStopInfo.find((stop) => stop?.id === id)
            const stored = storageReady ? readStoredBusStop(id) : undefined
            const name = info && !info.unknown && info.name !== id
              ? busStopDisplayName(info.name)
              : info?.unknown ? "Stop unavailable" : stored ? busStopDisplayName(stored.name) : busArrivals.loading ? undefined : "Loading stop"
            const nightRoutes = info?.routes ?? []
            const nightOnly = rows.length === 0 && !busArrivals.loading &&
              nightRoutes.length > 0 && nightRoutes.every((route) => /^n\d/i.test(route))
            return (
              <div key={id} data-bus-stop-card={id}>
                <BusArrivalsBoard
                  stopName={name}
                  stopPointId={id}
                  stopLetter={info?.unknown ? undefined : info?.letter ?? stored?.letter}
                  groupCount={busSkeletonGroupCount(stored)}
                  stopContext={info?.context ? tidyTowards(info.context) : null}
                  headingLevel={2}
                  data={rows}
                  now={busArrivals.fetchedAt ?? undefined}
                  groupBy="route"
                  groupSortBy="source"
                  pageSize={config.bus.rows ?? (isGlance ? 3 : undefined)}
                  behaviour={panelBehaviour}
                  pinFirst={arrivalsProps.pinFirst}
                  startDelayMs={unattended ? 400 : undefined}
                  loading={busArrivals.loading}
                  error={busError}
                  classNames={busLayout === "columns" ? BUS_COLUMNS_CLASS_NAMES : undefined}
                />
                {nightOnly ? (
                  <p data-night-only className="px-1 pt-2 text-sm text-muted-foreground">
                    Night buses only: {nightRoutes.map((route) => route.toUpperCase()).join(", ")}.
                  </p>
                ) : null}
              </div>
            )
          })}
        </div>
      )
    }
    if (kind === "river" && riverStopIds.length > 1) {
      return (
        <div
          className="flex flex-col gap-6"
          data-river-piers={riverStopIds.length}
        >
          {arrivalsByPier(riverStopIds, riverArrivals.data).map((pier) => (
            <RiverBusArrivalsBoard
              key={pier.id}
              stopName={
                riverPierName(pier.id) ??
                pier.rows[0]?.stationName ??
                (storageReady ? readStoredRiverPierName(pier.id) : undefined) ??
                "River"
              }
              stopPointId={pier.id}
              headingLevel={2}
              data={pier.rows}
              now={riverArrivals.fetchedAt ?? undefined}
              groupBy="route"
              pageSize={config.river.rows ?? (isGlance ? 3 : undefined)}
              behaviour={panelBehaviour}
              pinFirst={arrivalsProps.pinFirst}
              startDelayMs={unattended ? 800 : undefined}
              loading={riverArrivals.loading}
              error={riverError}
            />
          ))}
        </div>
      )
    }
    if (kind === "river") {
      return (
        <RiverBusArrivalsBoard
          stopName={
            riverPierName(riverStopId) ??
            riverArrivals.data[0]?.stationName ??
            (storageReady && riverStopId ? readStoredRiverPierName(riverStopId) : undefined) ??
            "River"
          }
          stopPointId={riverStopId || undefined}
          headingLevel={2}
          data={riverArrivals.data}
          now={riverArrivals.fetchedAt ?? undefined}
          groupBy="route"
          pageSize={config.river.rows ?? (isGlance ? 3 : undefined)}
          behaviour={panelBehaviour}
          pinFirst={arrivalsProps.pinFirst}
          startDelayMs={unattended ? 800 : undefined}
          loading={riverArrivals.loading}
          error={riverError}
        />
      )
    }
    if (kind === "cycle") {
      const cycleTiles =
        config.cycle.tiles ?? BOARD_SETTINGS.cycleTiles.defaultValue
      const cycleSurface =
        config.cycle.surface ?? BOARD_SETTINGS.cycleSurface.defaultValue
      const cycleLoading =
        cyclePoints.loading && cyclePoints.data.length === 0 && !cycleError

      if (cycleSurface === "display") {
        if (cycleLoading) {
          return <CycleHireDocksDisplaySkeleton tiles={cycleTiles} />
        }
        return (
          <CycleHireDocksDisplay
            data={cycleDocksShown}
            tiles={cycleTiles}
            behaviour={panelBehaviour}
            startDelayMs={unattended ? 1200 : undefined}
            error={cycleError}
            eBikes={cycleEBikes.data}
          />
        )
      }

      if (cycleLoading) {
        return <CycleHireMapSkeleton tiles={cycleTiles} />
      }
      if (cycleError) {
        return (
          <div
            className="flex items-center text-base text-destructive"
            style={{
              ...ARRIVALS_RHYTHM_VARS,
              height: `calc(var(--arrivals-row) * ${cycleTiles})`,
            }}
            role="alert"
          >
            {cycleError}
          </div>
        )
      }
      return (
        <CycleHireDocksMap
          data={cycleDocksShown}
          tiles={cycleTiles}
          showNavigation={!unattended}
        />
      )
    }

    if (status.loading && status.data.length === 0 && !status.error) {
      return unattended ? (
        <TubeStatusDisplaySkeleton tiles={statusProps.tiles || 4} />
      ) : (
        <TubeStatusBoardSkeleton />
      )
    }
    if (unattended && statusProps.surface === "strip") {
      return (
        <TubeStatusStrip
          data={statusData}
          now={status.fetchedAt ?? undefined}
          units={statusProps.tiles || 4}
          detailScope={statusProps.detailScope}
          detailLineIds={statusProps.detailLineIds}
          lineOrder={statusLineOrder}
          dwellMs={statusProps.dwellMs}
          startDelayMs={1500}
          error={status.error}
        />
      )
    }
    if (unattended) {
      return (
        <TubeStatusDisplay
          data={statusData}
          now={status.fetchedAt ?? undefined}
          tiles={statusProps.tiles}
          detailScope={statusProps.detailScope}
          detailLineIds={statusProps.detailLineIds}
          lineOrder={statusLineOrder}
          dwellMs={statusProps.dwellMs}
          startDelayMs={1500}
          error={status.error}
        />
      )
    }
    return (
      <TubeStatusBoard
        data={statusData}
        now={status.fetchedAt ?? undefined}
        hideHeader
        lineOrder={statusLineOrder}
        priorityLineIds={
          statusProps.detailScope === "network"
            ? statusProps.detailLineIds
            : undefined
        }
      />
    )
  }

  const renderStack = (
    kinds: readonly BoardPanelKind[],
    label: string,
    wide: boolean
  ) => {
    if (kinds.length === 0) return null
    return (
      <section
        className={
          wide && twoColumns
            ? "min-w-0 overflow-x-clip @min-[48rem]/board:col-span-2"
            : "min-w-0 overflow-x-clip"
        }
        aria-label={label}
      >
        <div className={`grid min-w-0 grid-cols-1 ${BOARD_RHYTHM_GAP_CLASS}`}>
          {kinds.map((kind) => {
            const plan = holdPlan.get(kind)
            if (plan?.waiting) {
              // Fill the screen below the loading panel so nothing visible
              // moves when it lands; the panel paints in its place after.
              return kind === firstWaiting ? (
                <div key={kind} className="min-h-svh min-w-0" aria-busy />
              ) : null
            }
            return (
              <BoardHeldPanel
                key={kind}
                holdKey={holdKeyFor(kind)}
                minHeight={plan?.minHeight}
                settled={!panelLive[kind].loading && panelLive[kind].count > 0}
                onSettledHeight={rememberPanelHeight}
              >
                {renderPanel(kind)}
              </BoardHeldPanel>
            )
          })}
        </div>
      </section>
    )
  }

  // `h-svh` sizes the first paint; inline previews fill their frame instead.
  const shellClass = isGlance
    ? `board-embed board-glance ${BOARD_SHELL_CONTAINER_CLASS} box-border flex ${isPreview ? "h-full" : "h-svh"} min-h-0 w-full flex-col overflow-hidden overscroll-none [touch-action:manipulation] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${embedded || isPreview ? "p-5" : ""}`
    : isPreview
      ? `board-embed ${BOARD_SHELL_CONTAINER_CLASS} box-border h-full w-full [touch-action:pan-y] [scrollbar-width:none] overflow-y-auto overscroll-y-contain ${BOARD_SHELL_PADDING_CLASS} [&::-webkit-scrollbar]:hidden`
      : fillScreen
        ? `board-embed ${BOARD_SHELL_CONTAINER_CLASS} box-border h-svh w-full [touch-action:pan-y] [scrollbar-width:none] overflow-y-auto overscroll-y-contain ${BOARD_SHELL_PADDING_CLASS} [&::-webkit-scrollbar]:hidden`
        : `${BOARD_SHELL_CONTAINER_CLASS} box-border min-h-svh w-full ${BOARD_SHELL_PADDING_CLASS}`

  const boardShellStyle: CSSProperties = {
    ...(isGlance ? {} : ARRIVALS_RHYTHM_VARS),
    ...(isGlance
      ? isPreview
        ? {}
        : boardGlanceGutterCss(20)
      : homeScreenPadding),
  }

  const rateLimited =
    (showRail && arrivals.rateLimited) ||
    (showBus && busArrivals.rateLimited) ||
    (showRiver && riverArrivals.rateLimited) ||
    (showCycle && cyclePoints.rateLimited) ||
    (showStatus && status.rateLimited)
  const hasLiveData =
    (showRail && arrivals.data.length > 0) ||
    (showBus && busArrivals.data.length > 0) ||
    (showRiver && riverArrivals.data.length > 0) ||
    (showCycle && cyclePoints.data.length > 0) ||
    (showStatus && status.data.length > 0)
  const waitingOnLive =
    (showRail && arrivals.loading && !arrivals.rateLimited) ||
    (showBus && busArrivals.loading && !busArrivals.rateLimited) ||
    (showRiver && riverArrivals.loading && !riverArrivals.rateLimited) ||
    (showCycle && cyclePoints.loading && !cyclePoints.rateLimited) ||
    (showStatus && status.loading && !status.rateLimited)
  const showRateLimitScreen =
    boardReady &&
    !isPreview &&
    !keyRejected &&
    rateLimited &&
    !hasLiveData &&
    !waitingOnLive

  if (!surfaceReady) {
    return (
      <div className={shellClass} style={boardShellStyle}>
        {isPreview ? null : <h1 className="sr-only">Live board</h1>}
      </div>
    )
  }

  if (!boardReady) {
    return (
      <div className={shellClass} style={boardShellStyle}>
        {isPreview ? null : <h1 className="sr-only">Live board</h1>}
        <BoardViewRecovery onLoad={handleRecoveredBoard} />
      </div>
    )
  }

  if (showRateLimitScreen) {
    return (
      <div
        className={`${shellClass} flex items-center justify-center`}
        style={boardShellStyle}
      >
        <BoardRateLimitScreen
          onRetry={requestFreshData}
          retrying={refreshing}
        />
      </div>
    )
  }

  return (
    // The element that goes fullscreen is drawn over the browser's own black
    // backdrop and has no background, so give it the page's theme background.
    <div
      ref={boardRootRef}
      className={`${shellClass} [&:fullscreen]:bg-background [&:-webkit-full-screen]:bg-background`}
      style={boardShellStyle}
    >
      {isPreview ? null : (
        <Toaster
          id={DEPLOY_SKEW_TOASTER_ID}
          containerAriaLabel="Board notifications"
          offset={TOAST_OFFSET}
          mobileOffset={TOAST_OFFSET}
        />
      )}
      {isPreview ? null : <h1 className="sr-only">Live board</h1>}
      {topCardParts ? (
        <BoardSharedStrip
          parts={topCardParts}
          editHref={editHref}
          onDismiss={handleDismissTopCard}
        />
      ) : null}
      <div
        className={
          isGlance
            ? "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
            : twoColumns
              ? BOARD_TWO_COLUMN_CLASS
              : BOARD_ONE_COLUMN_CLASS
        }
      >
        {isGlance ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {renderPanel("rail")}
          </div>
        ) : (
          <>
            {renderStack(slots.p1, "Wide slot", true)}
            {renderStack(slots.p2, "Narrow slot", false)}
          </>
        )}
      </div>
      {showStatus && status.error && !status.rateLimited ? (
        <p className="mt-3 text-sm text-muted-foreground">{status.error}</p>
      ) : null}
      {isPreview ? null : (
        <BoardViewFooter
          sources={pollSources}
          onRefresh={
            isGlance && config.behaviour === "unattended"
              ? undefined
              : requestFreshData
          }
          refreshing={refreshing}
          stale={awaitingFresh}
          compact={isGlance}
          editHref={isGlance ? undefined : editHref}
          sharePath={
            isGlance || embedded ? undefined : (sharePath ?? undefined)
          }
          shareTitle={shareTitle}
          fullscreenLabel={
            !isGlance && fullscreen.available && !fromHomeScreen && !embedded
              ? fullscreen.active
                ? "Exit full screen"
                : "Full screen"
              : undefined
          }
          onFullscreen={
            !isGlance && fullscreen.available && !fromHomeScreen && !embedded
              ? fullscreen.toggle
              : undefined
          }
          fullscreenError={fullscreen.error}
          onAddToHomeScreen={
            !isGlance && offerInstall && platform === "ios"
              ? () => {
                  setHomeScreenTipAsked(true)
                  window.scrollTo({ top: 0, behavior: "smooth" })
                }
              : undefined
          }
          onChromiumInstall={
            !isGlance && offerInstall && platform === "chromium"
              ? promptNativeInstall
              : undefined
          }
        />
      )}
      {demo ? (
        <BoardViewDemoNotice
          open={demoNoticeOpen}
          setupHref={demoSetupHref}
          onDismiss={handleDismissDemoNotice}
        />
      ) : null}
    </div>
  )
}
