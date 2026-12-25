"use client"

import { riverPierDirection } from "@/lib/tfl/river-pier-directions"

import {
  useEffect,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react"
import dynamic from "next/dynamic"
import { ArrowLeft, LocateFixed, Search } from "lucide-react"
import type { ExplorerTubeRailPoint } from "@/lib/tfl/explorer/common"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"
import {
  enrichBusStopsAction,
  searchBusStopsAction,
} from "@/lib/tfl/homepage-live/actions"
import {
  appendLiveOnly,
  combinedReducer,
  createLiveSearch,
  initialCombinedState,
  NO_PLACES,
  type LiveSearch,
} from "@/lib/tfl/homepage-live/combined-search"
import {
  liveHitOfBus,
  nextActiveIndex,
  placeHitOfRow,
  rankBusHits,
  stationHitOf,
  stationPointOfRow,
  type PlaceHit,
} from "@/lib/tfl/homepage-live/search"
import {
  COLLAPSED_ITEMS,
  dayRoutes,
  groupSearchRows,
} from "@/lib/tfl/homepage-live/search-groups"
import {
  estimateKeyboardHeight,
  measureKeyboardHeight,
  readKeyboardHeight,
  writeKeyboardHeight,
} from "@/lib/tfl/homepage-live/keyboard-zone"
import {
  browseRows,
  stationsInFrame,
  busStopDots,
  PIN_MIN_ZOOM,
  fitFor,
  frameMatches,
  frameWins,
  inFrame,
  leadWith,
  provisionalFrame,
  searchInFrame,
  strongestRows,
  type Frame,
} from "@/lib/tfl/homepage-live/search-frame"
import {
  MAP_SEARCH_RADIUS_METERS,
  MAP_SELECTED_ZOOM,
  distanceMeters,
} from "@/lib/tfl/geo"
import { nearbyExplorerPoints } from "@/lib/tfl/explorer-point-search"
import { mergePointStore, pointStoreValues } from "@/lib/tfl/map-point-store"
import { normaliseRailPoint } from "@/lib/tfl/explorer-point-normalise"
import {
  NEAREST_LIMIT,
  nearestBusRows,
  noMatchFor,
  rowsForMode,
  searchesBusStops,
  servedRows,
  type SearchMode,
} from "@/lib/tfl/homepage-live/search-mode"
import { searchBoardCycleDocks } from "@/lib/tfl/board-place-search-action"
import { CycleHireDockMarker } from "@/components/tfl/cycle-hire/cycle-hire-dock-marker"
import {
  adoptServedStopIndex,
  loadStopSearch,
  type StopRow,
  type StopSearchKit,
} from "@/lib/tfl/stop-index"
import { StopLetterBadge } from "@/components/tfl/arrivals/stop-letter-badge"
import { StationName } from "@/components/tfl/station-name"
import { useKeptStopName } from "@/components/board/customise/use-kept-stop-name"
import type { StationLabelFormatResult } from "@/lib/tfl/station-typography"
import { LineColorBar } from "@/components/tfl/brand/line-badge"
import { RouteChipColumn } from "@/components/home/route-chip-column"
import { RiverRouteChip } from "@/components/tfl/arrivals/river-route-chip"
import { riverRouteUnderlineVars } from "@/lib/tfl/river-route-map"
import { ChosenMark } from "@/components/board/customise/chosen-mark"
import { useBusStops } from "@/components/board/customise/use-bus-stops"
import { cn } from "@/lib/utils"
import { busStopDisplayName, tidyDisplayName, towardsText } from "@/lib/tfl/display-name"
import { filterExplorerRiverPoints } from "@/lib/tfl/explorer-river-search"
import { pointsByDistance } from "@/lib/tfl/customise-editor-map"
import { filterRiverBusLineIds } from "@/lib/tfl/river-bus"

/** A mouse on a device that hovers: a tap (and the page moving under it) never lights a row. */
const pointsWithHover = (event: { pointerType: string }) =>
  event.pointerType === "mouse" && window.matchMedia("(hover: hover)").matches


/** Enough rows that every stop of a same-name place (Bank Station A–K) arrives. */
const INSTANT_LIMIT = 40
/** The most of the screen the open view will leave above the field to keep it in place. */
const MAX_OPEN_TOP_SHARE = 0.25

/**
 * The gap the open view puts above the field so the field stays exactly where it was
 * tapped: its distance from the top of the open view, which starts at the site header's
 * height (not its painted bottom, a border lower). Unrounded, so it lands to the pixel.
 */
const openViewInset = (field: HTMLElement | null) => {
  if (!field) return 0
  const probe = document.createElement("div")
  probe.style.cssText = "position:fixed;visibility:hidden;top:var(--site-header-height)"
  document.body.appendChild(probe)
  const viewTop = probe.getBoundingClientRect().top
  probe.remove()
  const gap = field.getBoundingClientRect().top - viewTop
  return Math.min(window.innerHeight * MAX_OPEN_TOP_SHARE, Math.max(0, gap))
}

const SearchMap = dynamic(
  () =>
    import("@/components/explorer/explorer-point-map").then(
      (mod) => mod.ExplorerPointMap
    ),
  {
    ssr: false,
    loading: () => <div className="size-full bg-muted" aria-hidden />,
  }
)

type Replay = { fixture: string; round: number } | undefined

/** The station's lines as the registry's square-ended LineColorBar dashes, never rounded pills. */
const LineMarks = ({ lines }: { lines: readonly string[] }) => (
  <span className="flex flex-wrap items-center justify-end gap-1" aria-hidden>
    {lines.slice(0, 8).map((line) => (
      <span key={line} className="w-4">
        <LineColorBar lineId={line} heightClass="h-1.5" />
      </span>
    ))}
  </span>
)

const RouteChips = ({ routes }: { routes: readonly string[] }) => (
  <RouteChipColumn routes={routes} collapse />
)

/**
 * The room a name has in its row: the row's width less its siblings (a stop
 * letter) and the gaps. The name fits against this, not its own box, so its slot
 * can be as wide as the name and the letter sits right after it (A5).
 */
const useNameRoom = (nameFirst: boolean) => {
  const ref = useRef<HTMLSpanElement>(null)
  const [room, setRoom] = useState<number>()
  useLayoutEffect(() => {
    const row = ref.current?.parentElement
    if (!row) return
    const top = row.parentElement
    const measure = () => {
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0
      const siblings = [...row.children].filter((child) => child !== ref.current)
      const taken = siblings.reduce(
        (sum, child) => sum + child.getBoundingClientRect().width + gap,
        0
      )
      const width = nameFirst && top
        ? top.clientWidth - (parseFloat(getComputedStyle(top).columnGap) || 0) - 4.5 * parseFloat(getComputedStyle(document.documentElement).fontSize)
        : row.clientWidth
      setRoom(Math.max(0, Math.floor(width - taken)))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(nameFirst && top ? top : row)
    return () => observer.disconnect()
  }, [nameFirst])
  return { ref, room }
}

/** Painted text only: skips the zero-size and absolutely placed find helpers. */
const paintsText = (el: HTMLElement | null, root: HTMLElement) => {
  for (let node = el; node && node !== root; node = node.parentElement) {
    const style = getComputedStyle(node)
    if (style.position === "absolute" || parseFloat(style.fontSize) < 2) return false
  }
  return true
}

/** Widest painted line of the text inside `el`, px (a wrapped box is wider than its lines). */
const widestLine = (el: HTMLElement) => {
  const left = el.getBoundingClientRect().left
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let widest = 0
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    if (!text.textContent?.trim() || !paintsText(text.parentElement, el)) continue
    const range = document.createRange()
    range.selectNodeContents(text)
    for (const rect of range.getClientRects())
      if (rect.width > 0.5) widest = Math.max(widest, rect.right - left)
  }
  return widest
}

/**
 * A stop or station name that is never clipped, fitted the way the Board's
 * stop title is (StationNameTitle): try the full name on two lines before
 * abbreviating. No scale-down, so every
 * row keeps one text size. It fits against the room beside the stop letter
 * (useNameRoom), and its slot is only as wide as the name's widest line, so the
 * letter follows the name even when it wraps. Visual only; the option's
 * aria-label has the full name.
 */
const ListName = ({ name, nameFirst, searchId, aliasIds }: { name: string; nameFirst: boolean; searchId?: string; aliasIds?: readonly string[] }) => {
  const { ref, room } = useNameRoom(nameFirst)
  // One name per stop in every view: a name another row already painted, else this row's own fit.
  const { kept, keep } = useKeptStopName(searchId ? [searchId, ...(aliasIds ?? [])] : undefined)
  const onFormat = useCallback((result: StationLabelFormatResult) => {
    if (!searchId) return
    const painted = result.lines.join(" ").replace(/\s+/g, " ").trim()
    // What is painted (the DOM text also carries invisible find-in-page completions).
    ref.current?.setAttribute("data-search-painted", painted)
    // Kept only once fitted against the row's room, never a first guess at its own box.
    if (!kept && room !== undefined) keep(name, result)
  }, [name, searchId, ref, room, kept, keep])
  // Width set on the DOM node, not in state: cleared, then the painted lines measured.
  useLayoutEffect(() => {
    const slot = ref.current
    if (!slot) return
    slot.style.width = ""
    const frame = requestAnimationFrame(() => {
      if (room === undefined) return
      const widest = Math.ceil(widestLine(slot))
      if (widest > 0 && widest < room) slot.style.width = `${widest + 1}px`
    })
    return () => cancelAnimationFrame(frame)
  }, [name, room, ref, kept?.text])
  return (
    <span ref={ref} data-search-row-name data-search-full-name={name} className="w-max max-w-full min-w-0 flex-initial" aria-hidden>
      <StationName
        name={name.replace(/\s+/g, " ")}
        // A kept name is shown as painted elsewhere; it wraps in a narrower row, never cut.
        layout={kept ? "fixed" : "auto"}
        lines={kept ? [kept.text] : undefined}
        // The first painted frame is the fitted name: a row never changes its name after it shows.
        fitBeforePaint
        maxWidth={room}
        maxLines={2}
        allowAbbreviation
        allowScaleDown={false}
        nowrap={false}
        onFormat={onFormat}
      />
    </span>
  )
}


export const SearchRowBody = ({ name, letter, detail, marks, nameFirst = false, searchId, aliasIds }: {
  name: string
  letter?: string
  detail?: string
  marks?: ReactNode
  nameFirst?: boolean
  /** The stop's id: its row shows the one name every view of that stop shows. */
  searchId?: string
  /** Other ids of the same stop (a station's hub and member ids). */
  aliasIds?: readonly string[]
}) => (
  <span className="flex min-w-0 flex-1 flex-col self-center">
    <span className="flex min-w-0 items-start gap-3" data-search-row-top>
      <span className={cn("flex min-w-0 flex-initial items-center gap-2 text-lg leading-snug", nameFirst && "max-w-[calc(100%-4.5rem-0.75rem)]")}>
        <ListName name={name} nameFirst={nameFirst} searchId={searchId} aliasIds={aliasIds} />
        {letter ? <span data-search-row-letter><StopLetterBadge letter={letter} size="sm" /></span> : null}
      </span>
      {marks ? <span className={cn("flex min-w-8 flex-1 justify-end [&>span]:max-w-full", nameFirst && "min-w-[4.5rem]")}>{marks}</span> : null}
    </span>
    {detail ? <span data-search-row-detail className="block w-full text-sm text-balance text-muted-foreground">{detail}</span> : null}
  </span>
)

const rowLabel = (row: StopRow) =>
  row.kind === "station"
    ? `${tidyDisplayName(row.name)}, station`
    : `${busStopDisplayName(row.name)}${row.letter ? `, stop ${row.letter}` : ""}${row.towards ? `, ${towardsText(row.towards)}` : ""}, bus stop`

/**
 * A lit row runs edge to edge: the fill carries on over the list's side
 * padding (1rem) without moving anything. Used only while a mouse hovers.
 */
export const ROW_HOVER =
  "bg-muted shadow-[-1rem_0_0_var(--color-muted),1rem_0_0_var(--color-muted)]"

/**
 * A results scroller hides its scrollbar and reserves no gutter: rows run the card's full width,
 * left and right alike, so a classic scrollbar never leaves a dead strip. Wheel, touch and keyboard
 * still scroll it.
 */
export const SCROLL_HIDDEN_BAR =
  "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden scroll-fade [--scroll-fade-size:2rem]"

const pointOfRow = (row: StopRow): ExplorerPoint => ({
  id: row.id,
  name: row.name,
  kind: "stopPoint",
  lat: row.lat,
  lon: row.lon,
  ...(row.kind === "bus"
    ? { modes: ["bus"], stopLetter: row.letter, towards: row.towards }
    : {
        modes: row.modes.filter((mode) => mode !== "bus"),
        lineIds: [...row.lines],
      }),
})

const MIN_FIT_PX = 18
const MIN_PLACEHOLDER_PX = 14
let measureContext: CanvasRenderingContext2D | null | undefined

/**
 * The big search text keeps its full name by shrinking to fit the box, never
 * below 18 px (16 px or more keeps iOS from zooming). The input has a fixed
 * height, so changing the size moves nothing.
 */
const useFitFontSize = (
  ref: RefObject<HTMLInputElement | null>,
  text: string
) => {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      measureContext ??= document.createElement("canvas").getContext("2d")
      if (!measureContext) return
      const max = matchMedia("(min-width: 640px)").matches ? 48 : 30
      const style = getComputedStyle(el)
      measureContext.font = `${style.fontWeight} ${max}px ${style.fontFamily}`
      const width = measureContext.measureText(text || el.placeholder).width
      const room = el.clientWidth
      const fitPx =
        room > 0 && width > room ? Math.floor((max * room) / width) : null
      el.style.fontSize =
        fitPx === null ? "" : `${Math.max(MIN_FIT_PX, fitPx)}px`
      // Typed text stays at 18 px or more (iOS zoom); only the placeholder may go smaller to fit.
      if (!text && fitPx !== null && fitPx < MIN_FIT_PX) {
        // Glyph widths don't scale linearly at small sizes, so step down until it measures in.
        let px = Math.max(MIN_PLACEHOLDER_PX, fitPx)
        const widthAt = (size: number) => {
          measureContext!.font = `${style.fontWeight} ${size}px ${style.fontFamily}`
          return measureContext!.measureText(el.placeholder).width
        }
        while (px > MIN_PLACEHOLDER_PX && widthAt(px) > room) px -= 1
        el.style.setProperty("--placeholder-size", `${px}px`)
      } else {
        el.style.removeProperty("--placeholder-size")
      }
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    // The first fit can run on the fallback font; fit again once the web font is in.
    document.fonts?.addEventListener("loadingdone", fit)
    void document.fonts?.ready.then(fit)
    return () => {
      observer.disconnect()
      document.fonts?.removeEventListener("loadingdone", fit)
    }
  }, [ref, text])
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener("abort", () => {
      clearTimeout(timer)
      resolve()
    })
  })

const localStore = () => {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

type MapFit = {
  attempt: number
  origin: { lat: number; lon: number } | null
  radiusMeters: number
  key: number
}
const NO_FIT: MapFit = {
  attempt: -1,
  origin: null,
  radiusMeters: MAP_SEARCH_RADIUS_METERS,
  key: 0,
}

type Option = { id: string; label: string }
type Entry = {
  option: Option
  row?: StopRow
  dock?: ExplorerPoint
}

export const dockCounts = (dock: ExplorerPoint) =>
  // Counts not read yet are unknown, not zero: a blank line of the same height until they arrive.
  dock.bikes == null && dock.eBikes == null && dock.spaces == null
    ? "\u00a0"
    : `${Math.max(0, (dock.bikes ?? 0) - (dock.eBikes ?? 0))} bikes · ${dock.eBikes ?? 0} e-bikes · ${dock.spaces ?? 0} spaces`

export const DockMarker = ({ dock }: { dock: ExplorerPoint }) => {
  const bikes = dock.bikes ?? 0
  const eBikes = dock.eBikes ?? 0
  const spaces = dock.spaces ?? 0
  return (
    <CycleHireDockMarker
      dock={{
        id: dock.id,
        name: dock.name,
        bikes,
        eBikes,
        spaces,
        docks: bikes + spaces,
        brokenDocks: 0,
        standardBikes: Math.max(0, bikes - eBikes),
        lat: dock.lat,
        lon: dock.lon,
      }}
      size={32}
      className="shrink-0 self-center"
    />
  )
}

const MODE_COPY: Record<SearchMode, { label: string; list: string; all: string; field: string }> = {
  rail: { label: "Search a station", list: "Matching stations", all: "stations", field: "Station" },
  bus: { label: "Search a bus stop", list: "Matching bus stops", all: "stops", field: "Bus stop" },
  cycle: { label: "Search a dock", list: "Matching docks", all: "docks", field: "Dock" },
  river: { label: "Search a pier", list: "Matching piers", all: "piers", field: "Pier" },
}

/** Cycle mode: docks by name, or nearest the anchor while the field is empty. */
const useDockSearch = (
  on: boolean,
  query: string,
  near: { lat: number; lon: number } | undefined
) => {
  const [found, setFound] = useState<{ key: string; docks: ExplorerPoint[]; error?: string }>({
    key: "",
    docks: [],
  })
  const key = on ? `${query.trim()}|${near?.lat},${near?.lon}` : ""
  useEffect(() => {
    if (!key) return
    let live = true
    const timer = setTimeout(() => {
      void searchBoardCycleDocks(query, near).then((result) => {
        if (!live) return
        setFound(
          result.ok
            ? { key, docks: result.docks }
            : { key, docks: [], error: result.error }
        )
      })
    }, query.trim() ? 250 : 0)
    return () => {
      live = false
      clearTimeout(timer)
    }
    // `key` carries the query and the anchor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return { docks: found.docks, error: found.error, pending: Boolean(key) && found.key !== key }
}

export type PlaceSearchProps = {
  /** Resolves a chosen station to the StopPoints that carry its arrivals; also feeds "Near me". */
  stations: readonly ExplorerTubeRailPoint[]
  hubStationIds: Readonly<Record<string, string>>
  anchor?: { lat?: number; lon?: number }
  /** The Board's place (station point id or bus stop id), held as the best row while it is in the map frame. */
  currentId?: string
  replay?: Replay
  /** Replay only: holds TfL's answer back so the index rows can be seen before the merge. */
  searchDelayMs?: number
  onSelect: (hit: PlaceHit) => void
  onSelectRange?: (hits: PlaceHit[]) => void
  /**
   * A Board editor's search: one kind of place, and with an empty field the
   * nearest ones to `anchor`. Left out, the search is the homepage's.
   */
  mode?: SearchMode
  placeholder?: string
  /** Ids already on the board; their rows show the round tick instead of the +. */
  chosenIds?: readonly string[]
  /** Cycle mode: a dock was picked. */
  onSelectDock?: (dock: ExplorerPoint) => void
  /** Shown in the field at rest, e.g. the station already chosen. */
  restingValue?: string
  /** Desktop (lg+) only, while open: docked on the right, pushing the search column left. */
  aside?: ReactNode
  onOpenChange?: (open: boolean) => void
  /**
   * Customise discovery on a wide screen: the open view stays inside its
   * container (the right column over the editor's own map) instead of
   * covering the page. No second map; the results list is the one scroller.
   */
  contained?: boolean
  /** Contained only: shown between the field and the results (the phone sheet's map). */
  between?: ReactNode
  /**
   * Contained only: the listed results as map points while a query is typed
   * (null otherwise), so the editor's own map can pin and frame them.
   */
  onResultPoints?: (points: readonly ExplorerPoint[] | null) => void
  /**
   * Bus or dock editor: "Near me" hands your position to the editor (its own
   * map flies there) instead of opening the search view over the page.
   */
  onLocate?: (at: { lat: number; lon: number }) => void
  /** River editor: the piers it searches (on this device, no request), nearest first at rest. */
  piers?: readonly ExplorerPoint[]
}

/**
 * At rest a quiet field above the Board. Focus opens the search in place under
 * the sticky site header: the field stays where it is, and the map, the best
 * match held in place, then a keyboard-high zone holding the rest of the list
 * cover the main area below it (never the nav), so nothing moves when the
 * keyboard opens or closes.
 */
export const PlaceSearch = ({
  stations,
  hubStationIds,
  anchor,
  currentId,
  replay,
  searchDelayMs,
  onSelect,
  onSelectRange,
  mode,
  placeholder = "Station, stop or postcode",
  chosenIds,
  onSelectDock,
  restingValue,
  aside,
  onOpenChange,
  onLocate,
  contained = false,
  between,
  onResultPoints,
  piers,
}: PlaceSearchProps) => {
  const [state, dispatch] = useReducer(combinedReducer, initialCombinedState)
  const [open, setOpen] = useState(false)
  // Open, the field keeps its place: its gap under the site header, measured on focus.
  const [openTop, setOpenTop] = useState(0)
  const fieldRef = useRef<HTMLDivElement>(null)
  const [keyboardPx, setKeyboardPx] = useState(0)
  const resultsRef = useRef<HTMLDivElement>(null)
  const rangeAnchor = useRef<{ id: string; results: string } | null>(null)
  const lastActivation = useRef<{ id: string; at: number } | null>(null)
  const resizeRef = useRef<{ startY: number; startHeight: number; max: number } | null>(null)
  const [resultsHeight, setResultsHeight] = useState<number | null>(null)
  const [resultsMax, setResultsMax] = useState(84)
  const [activeId, setActiveId] = useState<string | null>(null)
  // Counts keyboard moves, so the option they land on is scrolled into view (the pointer's are not).
  const [keyMoves, setKeyMoves] = useState(0)
  // Set by each keyboard move and cleared by the one scroll it asks for, so a later hover never scrolls.
  const keyboardScrollPending = useRef(false)
  // Where the pointer was at the last keyboard move: until it moves away, rows sliding under it
  // fire mouseenter without the person pointing at them, and must not take the selection.
  const keyboardPointer = useRef<{ x: number; y: number } | null | undefined>(undefined)
  const [expanded, setExpanded] = useState<{ query: string; all: boolean }>({
    query: "",
    all: false,
  })
  // A new object when the index loads and when a fresher served copy replaces it in place.
  const [index, setIndex] = useState<{ kit: StopSearchKit } | null>(null)
  const indexReady = index !== null
  // The map's view is the search range; until the map reports it, the box around the Board place.
  const [frame, setFrame] = useState<Frame>(() => provisionalFrame(anchor))
  const [zoom, setZoom] = useState(MAP_SELECTED_ZOOM)
  // The fit to a typed search's results when none is in the frame, once per search (attempt).
  const [fit, setFit] = useState<MapFit>(NO_FIT)
  // While a query is typed, the range it searches: our own fit moves the map but not the range; the user's moves do.
  const [pinnedRange, setPinnedRange] = useState<Frame | null>(null)
  const [locateNote, setLocateNote] = useState<string | undefined>()
  // "Near me" in a bus or dock editor: the places nearest you, not the Board's anchor.
  const [located, setLocated] = useState<{ lat: number; lon: number } | undefined>()
  const inputRef = useRef<HTMLInputElement>(null)
  const keyboardRef = useRef(0)
  // The pointer's last place on the page, so a keyboard move knows where it sits.
  const pointerAt = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    const track = (event: Event) => {
      const { clientX: x, clientY: y } = event as globalThis.MouseEvent
      pointerAt.current = { x, y }
    }
    // Hovering does not always move the pointer, so a click or a hover also marks where it is.
    window.addEventListener("pointermove", track, { passive: true, capture: true })
    window.addEventListener("pointerdown", track, { passive: true, capture: true })
    window.addEventListener("mouseover", track, { passive: true, capture: true })
    return () => {
      window.removeEventListener("pointermove", track, { capture: true })
      window.removeEventListener("pointerdown", track, { capture: true })
      window.removeEventListener("mouseover", track, { capture: true })
    }
  }, [])
  const listId = useId()
  const optionId = (id: string) => `${listId}-${id}`

  // Arrow, Home and End can land on an option outside the visible list; bring it in, so Enter
  // never picks something the person cannot see. The list hides its scrollbar.
  useEffect(() => {
    if (!keyboardScrollPending.current || !activeId) return
    keyboardScrollPending.current = false
    document
      .getElementById(`${listId}-${activeId}`)
      ?.scrollIntoView({ block: "nearest" })
  }, [keyMoves, activeId, listId])

  const kitRef = useRef<StopSearchKit | null>(null)
  const mapPointStoreRef = useRef(new Map<string, ExplorerPoint>())
  const initialMapViewRef = useRef<{ center: { lat: number; lon: number }; bounds: Frame["bounds"] } | null>(null)
  const [mapStoreArmed, setMapStoreArmed] = useState(false)
  const [storedMapPoints, setStoredMapPoints] = useState<ExplorerPoint[]>([])
  const searchRef = useRef<LiveSearch | null>(null)
  const typed = state.query.trim() !== ""
  useLayoutEffect(() => {
    if (!contained || !typed || !resultsRef.current) return
    const height = resultsRef.current.getBoundingClientRect().height
    setResultsMax(Math.max(84, height))
  }, [contained, typed])
  const resizeResults = (height: number, max: number) => {
    setResultsHeight(Math.min(max, Math.max(84, height)))
  }
  const range = typed ? (pinnedRange ?? frame) : frame
  const latest = useRef({ range, anchor, replay, searchDelayMs, mode, stations })
  useEffect(() => {
    latest.current = { range, anchor: located ?? anchor, replay, searchDelayMs, mode, stations }
  })

  useEffect(() => {
    const nearestFor = (near: { lat: number; lon: number }): StopRow[] => {
      const { mode: kind, stations: all } = latest.current
      if (kind === "bus") {
        const kit = kitRef.current
        return kit ? nearestBusRows(kit.index, near) : []
      }
      if (kind !== "rail") return []
      return nearbyExplorerPoints(all.map(normaliseRailPoint), near, 2_000, NEAREST_LIMIT).flatMap(
        (point) => {
          const station = all.find((s) => s.id === point.id)
          return station
            ? [
                {
                  id: station.id,
                  name: station.displayName,
                  kind: "station" as const,
                  lat: station.lat,
                  lon: station.lon,
                  lines: station.lines,
                  modes: station.modes ?? [],
                },
              ]
            : []
        }
      )
    }
    const search = createLiveSearch({
      dispatch,
      instantFor: (query) => {
        const kit = kitRef.current
        const { range, anchor: near, mode: kind } = latest.current
        const at = near?.lat != null && near.lon != null ? { lat: near.lat, lon: near.lon } : undefined
        if (kind && !query.trim()) return at ? nearestFor(at) : []
        return kit && query.trim()
          ? rowsForMode(
              kit.searchStops(kit.index, query, {
                limit: INSTANT_LIMIT,
                near: kind ? at : range.center,
              }),
              kind
            )
          : []
      },
      merge: () => {
        const merge = kitRef.current?.mergeLiveResults ?? appendLiveOnly
        const kind = latest.current.mode
        return kind ? (instant, live) => rowsForMode(merge(instant, live), kind) : merge
      },
      fetchLive: async (query, signal) => {
        if (!searchesBusStops(latest.current.mode)) return []
        const {
          replay: request,
          searchDelayMs: delay,
          range,
          anchor,
          mode: kind,
        } = latest.current
        const near = kind ? anchor : range.center
        if (request && delay) await sleep(delay, signal)
        const result = await searchBusStopsAction(query, request)
        if (!result.ok) throw new Error(result.error)
        return rankBusHits(result.hits, query, near).map(liveHitOfBus)
      },
      enrich: async (ids) => {
        const result = await enrichBusStopsAction(ids, latest.current.replay)
        if (!result.ok) throw new Error(result.error)
        return Object.fromEntries(
          Object.entries(result.details).map(([id, d]) => [
            id,
            { letter: d.stopLetter, towards: d.towards, lines: d.routes },
          ])
        )
      },
    })
    searchRef.current = search
    return () => {
      search.dispose()
      searchRef.current = null
    }
  }, [])

  // After "Near me" in a bus or dock editor, open the list on what is nearest to you.
  useEffect(() => {
    if (!located) return
    if (open) searchRef.current?.type("")
    else inputRef.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [located])

  // The station list arrived after a query was typed: work the same query out again.
  const stationCount = stations.length
  useEffect(() => {
    if (stationCount > 0) searchRef.current?.indexReady()
  }, [stationCount])

  // The index is a big static chunk: fetched when the browser is idle or the box is focused.
  const ensureIndex = () => {
    if (kitRef.current) return
    loadStopSearch().then(
      (kit) => {
        kitRef.current = kit
        setIndex({ kit })
        searchRef.current?.indexReady()
        void adoptServedStopIndex(kit).then((changed) => {
          if (!changed) return
          setIndex({ kit })
          searchRef.current?.indexReady()
        })
      },
      () => undefined
    )
  }
  useEffect(() => {
    const start = () => ensureIndex()
    if (typeof requestIdleCallback === "function") {
      const handle = requestIdleCallback(start)
      return () => cancelIdleCallback(handle)
    }
    const timer = setTimeout(start, 400)
    return () => clearTimeout(timer)
  }, [])

  useFitFontSize(inputRef, open ? state.query : "")

  // The page behind never scrolls, and K grows to the real keyboard the first time it is seen.
  useEffect(() => {
    if (!open) return
    const html = document.documentElement
    const previous = [html.style.overflow, document.body.style.overflow]
    html.style.overflow = "hidden"
    document.body.style.overflow = "hidden"
    const viewport = window.visualViewport
    const measure = () => {
      if (!viewport) return
      const measured = measureKeyboardHeight(
        window.innerHeight,
        viewport.height
      )
      if (measured == null || measured <= keyboardRef.current) return
      keyboardRef.current = measured
      setKeyboardPx(measured)
      writeKeyboardHeight(localStore(), measured)
    }
    const frame = requestAnimationFrame(measure)
    viewport?.addEventListener("resize", measure)
    return () => {
      cancelAnimationFrame(frame)
      viewport?.removeEventListener("resize", measure)
      html.style.overflow = previous[0] ?? ""
      document.body.style.overflow = previous[1] ?? ""
    }
  }, [open])

  const openView = () => {
    if (open) return
    const px =
      readKeyboardHeight(localStore()) ??
      estimateKeyboardHeight(window.innerHeight)
    keyboardRef.current = px
    setKeyboardPx(px)
    setOpenTop(openViewInset(fieldRef.current))
    setFrame(provisionalFrame(anchor))
    setZoom(MAP_SELECTED_ZOOM)
    setOpen(true)
    if (!contained) onOpenChange?.(true)
    // An editor opens on the nearest places, before anything is typed.
    if (mode) searchRef.current?.type("")
  }

  const near =
    located ?? (anchor?.lat != null && anchor.lon != null ? { lat: anchor.lat, lon: anchor.lon } : undefined)
  const dockSearch = useDockSearch(open && mode === "cycle", state.query, near)
  // Docks and piers list as points, not stop-index rows.
  const pointsMode = mode === "cycle" || mode === "river"
  const pierQuery = mode === "river" && open ? state.query : null
  const pierMatches = useMemo(
    () =>
      pierQuery == null || !piers
        ? []
        : pointsByDistance(
            filterExplorerRiverPoints(piers, pierQuery),
            near ?? { lat: 51.5074, lon: -0.1278 }
          ),
    // `near` is read for the order only; it changes with the anchor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pierQuery, piers, near?.lat, near?.lon]
  )
  const docks = mode === "river" ? pierMatches : dockSearch.docks
  const chosen = new Set(chosenIds ?? [])

  if (!typed && pinnedRange) setPinnedRange(null)
  const anchorLat = anchor?.lat
  const anchorLon = anchor?.lon
  // Empty field: what is in the frame, led by the Board's place while it is in view.
  const browse = useMemo(() => {
    const kit = index?.kit
    if (!open || typed || !kit) return []
    const rows = browseRows(kit, frame)
    const isBoard = (row: StopRow) =>
      row.id === currentId ||
      (row.kind === "station" &&
        stationPointOfRow(row, stations, hubStationIds)?.id === currentId)
    if (currentId && rows.some(isBoard)) return leadWith(rows, isBoard)
    if (
      currentId ||
      anchorLat == null ||
      anchorLon == null ||
      !inFrame({ lat: anchorLat, lon: anchorLon }, frame)
    )
      return rows
    const away = (row: StopRow) =>
      distanceMeters(anchorLat, anchorLon, row.lat!, row.lon!)
    const nearest = rows.reduce<StopRow | undefined>(
      (best, row) => (!best || away(row) < away(best) ? row : best),
      undefined
    )
    return leadWith(rows, (row) => row === nearest)
  }, [
    open,
    typed,
    index,
    frame,
    currentId,
    anchorLat,
    anchorLon,
    stations,
    hubStationIds,
  ])
  // Match quality first, then in view: a strong match outside beats a weak one in view.
  const inFrameMatches = useMemo(() => {
    const found = index
      ? searchInFrame(index.kit, state.query, range, state.rows)
      : frameMatches(state.rows, range)
    return state.status !== "pending" &&
      !frameWins(state.query, found, state.rows, range)
      ? []
      : found
  }, [index, state.query, state.rows, state.status, range])
  // Typed: matches in the frame; with none there, the wider search, and the map fits to it once.
  // After our fit the map shows the best match's area: list what is in view there, so pins and list stay one set.
  const inViewMatches = useMemo(
    () =>
      index && typed && inFrameMatches.length === 0 && fit.key > 0
        ? searchInFrame(index.kit, state.query, frame, state.rows)
        : [],
    [
      index,
      typed,
      inFrameMatches.length,
      fit.key,
      state.query,
      state.rows,
      frame,
    ]
  )
  const listed = mode
    ? state.rows
    : !typed
    ? browse
    : inFrameMatches.length > 0
      ? inFrameMatches
      : inViewMatches.length > 0
        ? inViewMatches
        : state.rows
  // Bus stops no route serves have no arrivals: neither a pin nor a row.
  const served = useMemo(() => servedRows(listed), [listed])
  const busIds = contained && mode === "bus" && typed
    ? served.filter((row) => row.kind === "bus").map((row) => row.id)
    : []
  const { stops: resolvedBusStops, known: knownBusStops } = useBusStops(busIds)
  const detailIds = contained && typed && mode !== "bus"
    ? served.filter((row) => row.kind === "bus").slice(0, 12).map((row) => row.id)
    : []
  const { known: otherBusStops } = useBusStops(detailIds)
  const rows = useMemo(() => {
    const busNames = new Map(resolvedBusStops.flatMap((stop) =>
      stop && !stop.unknown && stop.name !== stop.id ? [[stop.id, stop.name] as const] : []
    ))
    return served.map((row) => {
      const name = busNames.get(row.id)
      if (row.kind !== "bus") return row
      const details = knownBusStops.get(row.id) ?? otherBusStops.get(row.id)
      return {
        ...row,
        ...(name ? { name } : {}),
        ...(details && !details.unknown && details.name !== details.id ? {
          letter: details.letter,
          towards: details.context?.replace(/^towards /, ""),
          lines: [...details.routes],
        } : {}),
      }
    })
  }, [served, resolvedBusStops, knownBusStops, otherBusStops])
  const wideFit =
    open &&
    !mode &&
    typed &&
    state.status !== "pending" &&
    inFrameMatches.length === 0 &&
    fit.attempt !== state.attempt
      ? fitFor(strongestRows(state.rows, state.query))
      : null
  if (wideFit) {
    setFit({ attempt: state.attempt, ...wideFit, key: fit.key + 1 })
    setPinnedRange(range)
  }
  const groups = useMemo(() => groupSearchRows(rows), [rows])
  const best = pointsMode ? undefined : groups.best
  const shown: { all: boolean } =
    expanded.query === state.query ? expanded : { all: false }
  const items = pointsMode ? [] : shown.all ? groups.items : groups.items.slice(0, COLLAPSED_ITEMS)
  const hasMore = !pointsMode && !shown.all && groups.items.length > COLLAPSED_ITEMS
  useEffect(() => {
    if (pointsMode) return
    const listed = rows
      .filter((row) => row.lat != null && row.lon != null)
      .map(pointOfRow)
    mergePointStore(mapPointStoreRef.current, listed)
    if (mapStoreArmed && open && index?.kit) {
      mergePointStore(
        mapPointStoreRef.current,
        stationsInFrame(index.kit, frame)
          .filter((row) => row.lat != null && row.lon != null)
          .map(pointOfRow)
      )
    }
    setStoredMapPoints(pointStoreValues(mapPointStoreRef.current))
  }, [pointsMode, rows, open, index, frame, mapStoreArmed])

  const points = useMemo(() => {
    if (pointsMode) {
      return docks.filter((dock) => dock.lat != null && dock.lon != null)
    }
    const listed = rows
      .filter((row) => row.lat != null && row.lon != null)
      .map(pointOfRow)
    // Until the user pans or zooms, draw only the current list so the
    // approved search view stays pixel-identical.
    return mapStoreArmed ? storedMapPoints : listed
  }, [docks, pointsMode, rows, mapStoreArmed, storedMapPoints])

  // Contained: hand the listed results to the editor's map while typing.
  const resultPointsRef = useRef(onResultPoints)
  useEffect(() => {
    resultPointsRef.current = onResultPoints
  })
  // Only the rows the list shows, so the map frames what you can read.
  // Keyed by ids: the list arrays are rebuilt every render.
  const listedRows = [best, ...items.map((item) => item.row)].filter(
    (row): row is StopRow => row != null && row.lat != null && row.lon != null
  )
  const listedKey = listedRows.map((row) => row.id).join(",")
  const listedPoints = useMemo(
    () =>
      pointsMode
        ? points
        : listedKey
          ? listedRows.map(pointOfRow)
          : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pointsMode, points, listedKey]
  )
  useEffect(() => {
    if (contained) onOpenChange?.(open && typed)
  }, [contained, open, typed, onOpenChange])
  const shownResults = contained && open && typed ? listedPoints : null
  useEffect(() => {
    resultPointsRef.current?.(shownResults)
  }, [shownResults])

  // Typed: the result stops stay pins at any zoom; the other stops in view are the dots below the pin zoom.
  const drawsDots = mode === undefined || mode === "bus"
  const resultPinIds = useMemo(
    () =>
      typed
        ? new Set(rows.filter((row) => row.kind === "bus").map((row) => row.id))
        : undefined,
    [typed, rows]
  )
  const busDots = useMemo(() => {
    const kit = index?.kit
    if (!open || !drawsDots || zoom >= PIN_MIN_ZOOM || !kit) return []
    // Result stops keep their dot under the pin: a result pin that would touch
    // another drops to that dot instead of piling up.
    return busStopDots(kit, frame)
  }, [open, drawsDots, zoom, index, frame])

  const close = () => {
    if (!contained) onOpenChange?.(false)
    setOpen(false)
    setMapStoreArmed(false)
    initialMapViewRef.current = null
    mapPointStoreRef.current = new Map()
    setStoredMapPoints([])
    setActiveId(null)
    setExpanded({ query: "", all: false })
    // The map remounts on the next open; a stale fit key would move it.
    setFit(NO_FIT)
    searchRef.current?.type("")
    inputRef.current?.blur()
  }

  const choose = (row: StopRow) => {
    const hit = placeHitOfRow(row, stations, hubStationIds)
    // Desktop keeps the results after a pick so a Shift-click can add the range from it;
    // a phone closes the search as before.
    const keepOpen = contained && onSelectRange && window.matchMedia("(min-width: 640px) and (hover: hover)").matches
    if (!keepOpen) close()
    onSelect(hit)
  }

  // Every pickable line in screen order: the sticky best match, then the zone's rows.
  const entries: Entry[] = []
  const pushRow = (row: StopRow) =>
    entries.push({ option: { id: row.id, label: rowLabel(row) }, row })
  if (best) pushRow(best)
  for (const dock of pointsMode ? docks : [])
    entries.push({
      option: { id: dock.id, label: `${tidyDisplayName(dock.name)}, ${mode === "river" ? "pier" : "dock"}` },
      dock,
    })
  for (const item of items) pushRow(item.row)
  const rangeResults = JSON.stringify([state.query, entries.map((entry) => entry.option.id)])
  useEffect(() => { rangeAnchor.current = null }, [rangeResults])
  const options = entries.map((entry) => entry.option)
  const active = activeId ? options.findIndex((option) => option.id === activeId) : -1
  const chooseDock = (dock: ExplorerPoint) => {
    close()
    onSelectDock?.(dock)
  }
  const activate = (entry: Entry | undefined, shift = false, now?: number) => {
    if (contained && entry && !shift && now !== undefined) {
      if (lastActivation.current?.id === entry.option.id && now - lastActivation.current.at < 500) return
      lastActivation.current = { id: entry.option.id, at: now }
    }
    if (entry?.row && onSelectRange) {
      const results = rangeResults
      const anchor = rangeAnchor.current?.results === results ? rangeAnchor.current.id : null
      const start = entries.findIndex((item) => item.option.id === anchor)
      const end = entries.indexOf(entry)
      if (shift && start >= 0 && end >= 0) {
        const hits = entries.slice(Math.min(start, end), Math.max(start, end) + 1)
          .flatMap((item) => item.row ? [placeHitOfRow(item.row, stations, hubStationIds)] : [])
        onSelectRange(hits)
        return
      }
      rangeAnchor.current = { id: entry.option.id, results }
    }
    if (entry?.row) choose(entry.row)
    else if (entry?.dock) chooseDock(entry.dock)
  }
  const rowById = new Map(rows.map((row) => [row.id, row]))
  const dockById = new Map(docks.map((dock) => [dock.id, dock]))
  // The sticky row holds the best match; for docks and piers, the first one.
  const head = best ? entries[0] : pointsMode ? entries[0] : undefined
  const mapSelectedId = entries[active]?.row?.id ?? entries[active]?.dock?.id ?? head?.row?.id ?? head?.dock?.id

  const locate = () => {
    if (!("geolocation" in navigator)) {
      setLocateNote("This browser cannot share your location.")
      return
    }
    setLocateNote(undefined)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if ((mode === "bus" || mode === "cycle" || mode === "river") && onLocate) {
          if (open) close()
          onLocate({ lat: coords.latitude, lon: coords.longitude })
          return
        }
        if (mode === "bus" || mode === "cycle") {
          // Bus stops and docks list nearest first: point the list at you and open it.
          setLocated({ lat: coords.latitude, lon: coords.longitude })
          return
        }
        const [nearest] = nearbyExplorerPoints(
          stations.map(normaliseRailPoint),
          { lat: coords.latitude, lon: coords.longitude },
          2_000,
          1
        )
        const point = stations.find((s) => s.id === nearest?.id)
        if (!point) {
          setLocateNote("No station within 2 km of you.")
          return
        }
        close()
        onSelect(stationHitOf(point))
      },
      () => setLocateNote("Location is off. Type a station instead."),
      { timeout: 8_000, maximumAge: 60_000 }
    )
  }

  // The station list is a separate load: until it is in, "no match" would be a guess.
  const stationsReady = mode !== "rail" || stations.length > 0
  const waitingForList = mode === "rail" && Boolean(state.query.trim()) && rows.length === 0 && !stationsReady
  const empty =
    mode === "river"
      ? docks.length === 0 && Boolean(state.query.trim())
      : mode === "cycle"
      ? !dockSearch.pending && !dockSearch.error && docks.length === 0 && Boolean(state.query.trim())
      : state.query.trim() && rows.length === 0 && indexReady && stationsReady && (state.status === "ok" || state.status === "idle")
  const nearestNote = mode && !state.query.trim() && entries.length > 0 ? "Nearest first." : null
  const footer =
    mode === "river"
      ? empty ? noMatchFor(mode) : nearestNote
      : mode === "cycle"
      ? (dockSearch.error ?? (empty ? noMatchFor(mode) : nearestNote))
      : state.status === "slow"
        ? "Searching bus stops…"
        : state.status === "failed"
          ? state.message
          : waitingForList
            ? "Loading stations…"
            : empty
            ? mode
              ? noMatchFor(mode)
              : NO_PLACES
            : nearestNote

  const optionProps = (option: Option, index: number) => ({
    id: optionId(option.id),
    "data-search-id": option.id,
    role: "option" as const,
    "aria-selected": index === active,
    "aria-label": option.label,
    onMouseDown: (event: MouseEvent) => event.preventDefault(),
  })

  // Hover lights the row under the pointer, unless the rows moved under a pointer that stayed put
  // after a keyboard move: that mouseenter is the list's doing, and must not take the selection.
  const hoverOption = (event: MouseEvent<HTMLElement>) => {
    const row = (event.target as Element).closest<HTMLElement>("[data-search-id]")
    if (!row || !resultsRef.current?.contains(row)) return
    const from = keyboardPointer.current
    if (from !== undefined) {
      // A scroll under a still pointer can report it half a pixel away, so allow a pixel of slack.
      if (
        !from ||
        (Math.abs(from.x - event.clientX) <= 1 && Math.abs(from.y - event.clientY) <= 1)
      ) {
        keyboardPointer.current = { x: event.clientX, y: event.clientY }
        return
      }
      keyboardPointer.current = undefined
    }
    keyboardScrollPending.current = false
    setActiveId(row.dataset.searchId ?? null)
  }

  // An editor's search shows each result's state as the round + or tick; the homepage's has none.
  const marked = chosenIds !== undefined

  const rowBody = (row: StopRow) => {
    const station =
      row.kind === "station"
        ? stationPointOfRow(row, stations, hubStationIds)
        : undefined
    // The chosen state is the round mark at the row end, so the detail never changes with it.
    const detail =
      row.kind === "station"
        ? station?.zone
          ? `Zone ${station.zone}`
          : ""
        : towardsText(row.towards) ?? ""
    const isChosen =
      chosen.has(row.id) ||
      Boolean(
        station &&
          (chosen.has(station.id) ||
            (station.aliasIds ?? []).some((id) => chosen.has(id)))
      )
    return (
      <>
        <SearchRowBody
          name={row.kind === "station" ? tidyDisplayName(row.name) : busStopDisplayName(row.name)}
          searchId={contained && marked ? row.id : undefined}
          letter={row.kind === "bus" ? row.letter : undefined}
          aliasIds={station ? [station.id, ...station.aliasIds, ...(station.hubId ? [station.hubId] : [])] : undefined}
          nameFirst={row.kind === "bus"}
          detail={detail}
          marks={row.kind === "station" ? (
            <span className="max-w-[45%] shrink-0 self-start pt-2"><LineMarks lines={station?.lines ?? row.lines} /></span>
          ) : <RouteChips routes={dayRoutes(row.lines)} />}
        />
        {marked ? <span data-row-action className="flex w-11 shrink-0 justify-center"><ChosenMark chosen={isChosen} className="self-start" /></span> : null}
      </>
    )
  }

  // One list, one row height: every row keeps the count line (blank until its counts are read), or none does.
  const anyCounts = docks.some(
    (dock) => dock.bikes != null || dock.eBikes != null || dock.spaces != null
  )
  const dockBody = (dock: ExplorerPoint) => (
    <>
      <SearchRowBody
        name={tidyDisplayName(dock.name)}
        searchId={contained && marked && mode === "river" ? dock.id : undefined}
        detail={mode === "river" ? riverPierDirection(dock.id) : anyCounts ? dockCounts(dock) : undefined}
        marks={mode === "river" ? <SearchResultRoutes routes={filterRiverBusLineIds(dock.lineIds)} /> : <DockMarker dock={dock} />}
      />
      {marked ? <span data-row-action className="flex w-11 shrink-0 justify-center"><ChosenMark chosen={chosen.has(dock.id)} className="self-start" /></span> : null}
    </>
  )
  const entryBody = (entry: Entry) =>
    entry.row ? rowBody(entry.row) : entry.dock ? dockBody(entry.dock) : null

  const listRow = "flex min-h-14 cursor-pointer items-start gap-3 border-b border-border py-2.5"

  return (
    // At rest and open it stacks over the Board's own layers and under the sticky site header.
    <div className="relative z-20">
      {/* Open: covers only the main area under the header; the nav stays visible and on top. */}
      <div
        className={
          contained
            ? "flex min-h-0 flex-col"
            : open
              ? "fixed inset-x-0 top-(--site-header-height) bottom-0 flex justify-center bg-background"
              : undefined
        }
      >
        <div
          className={cn(
            "flex w-full flex-col",
            contained ? "min-h-0" : open && "h-full max-w-3xl min-w-0"
          )}
          style={open && !contained ? { paddingTop: openTop } : undefined}
        >
          {/* Contained: the field area ends in its own hairline, so scrolled rows go under that, clear of the text's underline. */}
          <div className={cn(contained ? "shrink-0 border-b border-border px-4 pb-2" : open && "shrink-0 px-4 sm:px-8")}>
            {/* Square hairline underline, no fill: the approved A5 field (the DROP SQUARE exception). */}
            <div
              ref={fieldRef}
              className="flex h-[4.5rem] items-center gap-3 border-b border-foreground bg-transparent sm:h-[5.5rem]"
            >
              {open ? (
                // Takes the magnifier's place, so opening never narrows or moves the input;
                // the padding grows the tap target without growing the layout.
                <button
                  type="button"
                  onClick={close}
                  className="-m-2 flex shrink-0 items-center border-0 bg-transparent p-2 text-foreground"
                >
                  <ArrowLeft className="size-7" aria-hidden />
                  <span className="sr-only">Cancel</span>
                </button>
              ) : (
                <Search className="size-7 shrink-0" aria-hidden />
              )}
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-label={mode ? MODE_COPY[mode].label : "Search a station or bus stop"}
                aria-expanded={open && options.length > 0}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={
                  active >= 0 ? optionId(options[active]!.id) : undefined
                }
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                placeholder={open && mode ? MODE_COPY[mode].field : placeholder}
                value={open ? state.query : (restingValue ?? "")}
                onFocus={() => {
                  ensureIndex()
                  openView()
                }}
                onChange={(event) => {
                  setActiveId(null)
                  rangeAnchor.current = null
                  searchRef.current?.type(event.target.value)
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    // Handled here: a dialog around the field closes on the next Esc.
                    if (open || state.query) event.preventDefault()
                    close()
                    return
                  }
                  if (
                    event.key === "ArrowDown" ||
                    event.key === "ArrowUp" ||
                    event.key === "Home" ||
                    event.key === "End"
                  ) {
                    if (options.length === 0) return
                    event.preventDefault()
                    keyboardScrollPending.current = true
                    keyboardPointer.current = pointerAt.current
                    setActiveId(
                      options[
                        nextActiveIndex(active, event.key, options.length)
                      ]?.id ?? null
                    )
                    setKeyMoves((moves) => moves + 1)
                    return
                  }
                  if (event.key === "Enter") {
                    const entry = entries[active] ?? entries[0]
                    if (entry) {
                      event.preventDefault()
                      activate(entry)
                    }
                  }
                }}
                className="h-12 min-w-0 flex-1 bg-transparent text-3xl leading-none text-foreground outline-none placeholder:[font-size:var(--placeholder-size,inherit)] placeholder:text-muted-foreground sm:h-16 sm:text-5xl"
              />
              {/* "Near me" picks the nearest station; in a bus or dock editor it lists the nearest. */}
              <button
                type="button"
                onClick={locate}
                className="flex min-h-11 shrink-0 items-center border-0 bg-transparent px-1 text-muted-foreground hover:text-foreground"
              >
                <LocateFixed className="size-5" aria-hidden />
                <span className="sr-only">Near me</span>
              </button>
            </div>
            {locateNote ? (
              <p
                role="status"
                className="pt-2 text-sm text-balance text-muted-foreground"
              >
                {locateNote}
              </p>
            ) : null}
          </div>
          {contained && between ? <div className="shrink-0">{between}</div> : null}
          {open && (!contained || typed) ? (
            <>
              {contained ? null : (
              <div data-search-map className="relative min-h-0 flex-1">
                <SearchMap
                  points={points}
                  selectedId={mapSelectedId}
                  onSelect={(point) => {
                    const row = rowById.get(point.id)
                    const dock = dockById.get(point.id)
                    if (row) choose(row)
                    else if (dock) chooseDock(dock)
                  }}
                  cooperativeGestures={false}
                  busStopLabels={false}
                  busDots={busDots}
                  railLines
                  pinMinZoom={drawsDots ? PIN_MIN_ZOOM : undefined}
                  alwaysPinIds={resultPinIds}
                  initialView={{
                    lat: frame.center.lat,
                    lon: frame.center.lon,
                    zoom: MAP_SELECTED_ZOOM,
                  }}
                  onViewChange={(view) => {
                    const { center, bounds, byUser } = view
                    const first = initialMapViewRef.current
                    if (!first) {
                      initialMapViewRef.current = { center, bounds }
                    } else {
                      const moved =
                        distanceMeters(
                          first.center.lat,
                          first.center.lon,
                          center.lat,
                          center.lon
                        ) > 80
                      const firstArea =
                        (first.bounds.east - first.bounds.west) *
                        (first.bounds.north - first.bounds.south)
                      const nextArea =
                        (bounds.east - bounds.west) * (bounds.north - bounds.south)
                      const zoomed =
                        firstArea > 0 &&
                        (nextArea / firstArea > 1.25 || nextArea / firstArea < 0.8)
                      if (byUser || moved || zoomed) setMapStoreArmed(true)
                    }
                    setFrame({ center, bounds })
                    setZoom(view.zoom)
                    if (byUser) setPinnedRange(null)
                  }}
                  followSelected={false}
                  fitSearchKey={fit.key}
                  searchOrigin={fit.origin}
                  searchRadiusMeters={fit.radiusMeters}
                  className="min-h-0 rounded-none border-0"
                />
              </div>
              )}
              {contained ? (
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label="Resize results"
                  aria-valuemin={84}
                  aria-valuemax={Math.round(resultsMax)}
                  aria-valuenow={Math.round(resultsHeight ?? resultsMax)}
                  tabIndex={0}
                  className="group hidden h-3 shrink-0 cursor-row-resize touch-none items-center justify-center sm:flex"
                  onPointerDown={(event) => {
                    const height = resultsRef.current?.getBoundingClientRect().height ?? resultsMax
                    const max = resultsHeight === null ? Math.max(84, height) : resultsMax
                    setResultsMax(max)
                    resizeRef.current = { startY: event.clientY, startHeight: height, max }
                    event.currentTarget.setPointerCapture(event.pointerId)
                  }}
                  onPointerMove={(event) => {
                    const drag = resizeRef.current
                    if (drag) resizeResults(drag.startHeight + event.clientY - drag.startY, drag.max)
                  }}
                  onPointerUp={() => { resizeRef.current = null }}
                  onPointerCancel={() => { resizeRef.current = null }}
                  onKeyDown={(event) => {
                    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
                    event.preventDefault()
                    const height = resultsHeight ?? resultsRef.current?.getBoundingClientRect().height ?? resultsMax
                    resizeResults(height + (event.key === "ArrowUp" ? -24 : 24), resultsMax)
                  }}
                >
                  <span className="h-1 w-8 rounded-full bg-border group-hover:bg-muted-foreground" />
                </div>
              ) : null}
              <div
                ref={resultsRef}
                id={listId}
                role="listbox"
                aria-label={mode ? MODE_COPY[mode].list : "Matching stations and bus stops"}
                data-search-results={contained ? "contained" : undefined}
                onMouseOver={hoverOption}
                className={contained ? cn("min-h-0 overflow-y-auto overscroll-contain sm:max-h-(--results-height)", SCROLL_HIDDEN_BAR) : "shrink-0"}
                style={contained && resultsHeight !== null ? { "--results-height": `${resultsHeight}px` } as CSSProperties : undefined}
              >
                <div
                  className={cn(
                    "flex items-center gap-3 px-4 py-2",
                    mode === "cycle" ? "min-h-14" : "min-h-16",
                    !contained && "sm:px-8",
                    head && "cursor-pointer bg-muted"
                  )}
                  {...(head ? optionProps(head.option, 0) : { role: "presentation" })}
                  onClick={(event) => {
                    // The second click of a double-click is not a second choice: the list moves under it.
                    if (event.detail > 1) return
                    activate(head, event.shiftKey, event.timeStamp)
                  }}
                >
                  {head ? entryBody(head) : null}
                </div>
                <ul
                  role="group"
                  aria-label="More results"
                  className={contained ? "px-4" : "overflow-y-auto overscroll-contain px-4 sm:px-8"}
                  style={contained ? undefined : { height: keyboardPx }}
                >
                  <div role="presentation" className={mode === "cycle" ? "grid auto-rows-fr" : undefined}>
                  {entries.map((entry, at) =>
                    at === 0 && head ? null : (
                      <li
                        key={entry.option.id}
                        className={cn(
                          listRow,
                          entry.dock && mode !== "river" && "items-center",
                          at === active && (contained ? ROW_HOVER : "bg-muted")
                        )}
                        {...optionProps(entry.option, at)}
                        onClick={(event) => {
                    // The second click of a double-click is not a second choice: the list moves under it.
                    if (event.detail > 1) return
                    activate(entry, event.shiftKey, event.timeStamp)
                  }}
                      >
                        {entryBody(entry)}
                      </li>
                    )
                  )}
                  </div>
                  {footer || hasMore ? (
                    <li
                      role="presentation"
                      className="flex min-h-11 items-center justify-between gap-3 py-2 text-sm text-muted-foreground"
                    >
                      <span className="text-balance" aria-live="polite">
                        {footer}
                      </span>
                      {hasMore ? (
                        <button
                          type="button"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() =>
                            setExpanded({
                              query: state.query,
                              all: true,
                            })
                          }
                          className="shrink-0 border-0 bg-transparent p-0 text-foreground underline underline-offset-4"
                        >
                          {mode === "rail"
                            ? `All ${groups.items.length + (best ? 1 : 0)} stations`
                            : `All ${groups.busCount} stops`}
                        </button>
                      ) : null}
                    </li>
                  ) : null}
                </ul>
              </div>
            </>
          ) : null}
        </div>
        {open && aside ? (
          <aside
            aria-label="Live status"
            className="hidden w-96 shrink-0 overflow-y-auto overscroll-contain border-l border-border px-6 pb-6 lg:block xl:w-[28rem]"
            style={{ paddingTop: openTop }}
          >
            {aside}
          </aside>
        ) : null}
      </div>
      {/* Holds the field's place in the page while the field sits in the open view. */}
      {open && !contained ? <div aria-hidden className="h-[4.5rem] sm:h-[5.5rem]" /> : null}
    </div>
  )
}

/** A search result as the station/stop list draws it: name, optional detail, line marks. */
/** A pier's river routes: the Board's river chips, balanced by the shared chip column. */
export const SearchResultRoutes = ({ routes }: { routes: readonly string[] }) =>
  routes.length > 0 ? (
    <RouteChipColumn
      routes={routes}
      widen
      className="min-w-0 justify-start"
      renderChip={(route) => (
        <span className="inline-flex flex-col">
          <RiverRouteChip lineId={route} />
          <span
            data-line=""
            className="[--line-raw:var(--river-line-day)] dark:[--line-raw:var(--river-line-night)]"
            style={riverRouteUnderlineVars(route) as CSSProperties}
          >
            <LineColorBar heightClass="h-1" />
          </span>
        </span>
      )}
    />
  ) : null

export const SearchResultRow = ({
  name,
  id,
  aliasIds,
  detail,
  letter,
  lines,
  routes,
  onSelect,
  pressed,
  end,
  bare,
  hovered,
  onHoverChange,
}: {
  name: string
  /** The stop's id: the row then shows the one name every view of that stop shows. */
  id?: string
  /** Other ids of the same stop (a station's hub and member ids). */
  aliasIds?: readonly string[]
  detail?: string
  letter?: string
  lines?: readonly string[]
  /** River route ids (`rb1`). Drawn with the Board's river chip, not line dashes. */
  routes?: readonly string[]
  onSelect: () => void
  /** Set where the row toggles: whether it is chosen, with its mark in `end`. */
  pressed?: boolean
  end?: ReactNode
  /** No hairline under the row (a card with nothing below it). */
  bare?: boolean
  /** Its pin is under the pointer. */
  hovered?: boolean
  onHoverChange?: (hovered: boolean) => void
}) => (
  <li
    data-search-id={id}
    className={hovered ? ROW_HOVER : undefined}
    // A real pointer only: a tap must not leave the row lit (touch has no hover).
    onPointerEnter={
      onHoverChange &&
      ((event) => {
        if (pointsWithHover(event)) onHoverChange(true)
      })
    }
    onPointerLeave={
      onHoverChange &&
      ((event) => {
        if (pointsWithHover(event)) onHoverChange(false)
      })
    }
  >
    <button
      type="button"
      className={cn("flex min-h-14 w-full cursor-pointer items-start gap-3 py-2.5 text-left", !bare && "border-b border-border")}
      aria-pressed={pressed}
      aria-label={`${name}${letter ? `, stop ${letter}` : ""}`}
      // The second click of a double-click is not a second choice: the list may have moved under it.
      onClick={(event) => {
        if (event.detail > 1) return
        onSelect()
      }}
    >
      <SearchRowBody
        name={name}
        searchId={id}
        aliasIds={aliasIds}
        letter={letter}
        detail={detail}
        marks={routes && routes.length > 0 ? <SearchResultRoutes routes={routes} /> : lines && lines.length > 0 ? (
          <span className="max-w-[45%] shrink-0 self-start pt-2"><LineMarks lines={lines} /></span>
        ) : null}
      />
      {end ? <span data-row-action className="flex w-11 shrink-0 justify-center">{end}</span> : null}
    </button>
  </li>
)

