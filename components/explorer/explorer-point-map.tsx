"use client"

import { memo, useEffect, useMemo, useRef, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import maplibregl from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"
import { Loader2, MapPinOff, RotateCw, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { towardsText } from "@/lib/tfl/display-name"
import { webglAvailable } from "@/lib/tfl/webgl-available"
import { useDocumentDark } from "@/hooks/use-document-dark"
import {
  openFreeMapStyleUrl,
  SHORT_BASEMAP_CREDIT_BELOW_PX,
  TRANSIT_GEOMETRY_PUBLIC_ASSETS,
  withShortBasemapCredit,
} from "@/lib/tfl/geography-credits"
import { mapLineColorForBasemap } from "@/lib/tfl/dark-line-colours"
import { applyBasemapFills } from "@/lib/tfl/basemap-fills"
import {
  USER_DOT_COLLISION_PX,
  USER_DOT_HALO_PX,
  USER_DOT_RADIUS_PX,
  WALK_RING_LABEL,
  pickRingLabelSpot,
  ringLabelCandidates,
  userLocationPaint,
  walkRingCollection,
} from "@/lib/tfl/user-location-ring"
import { provideMissingStyleImages } from "@/components/tfl/maps/provide-missing-style-images"
import { TFL_MODAL_COLOURS } from "@/lib/tfl/brand-colours"
import {
  MAP_SEARCH_RADIUS_METERS,
  MAP_SELECTED_ZOOM,
  circleBounds,
  circlePolygon,
  fractionOutsideCircle,
  pointsCentroid,
} from "@/lib/tfl/geo"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"
import { CycleHireDockMarker } from "@/components/tfl/cycle-hire/cycle-hire-dock-marker"
import { StopLetterBadge } from "@/components/tfl/arrivals/stop-letter-badge"
import {
  STATION_LABEL_PX,
  STATION_LABEL_SELECTED_PX,
  spreadDiscs,
  stationMarkerGeometry,
  type Disc,
  type Obstacle,
} from "@/lib/tfl/map-marker-geometry"
import { stationCircleColors } from "@/lib/tfl/station-circle-paint"
import type { CycleHireDock } from "@/lib/tfl/cycle-hire-types"
import {
  ROUTE_ARROW_CHEVRONS,
  ROUTE_ARROW_COLLISION,
  ROUTE_ARROW_SIZE,
  routeArrowPoints,
  RIVER_ROUTE_WIDTH_STOPS,
  riverParallelOffsetPx,
  type RiverRouteLine,
} from "@/lib/tfl/river-route-map"
import {
  anchorsFrom,
  editorLabelAnchorOffsets,
  estimateLabelBox,
  fittingAnchors,
  type LabelAnchor,
} from "@/lib/tfl/customise-editor-map"
import {
  MARKER_SCALE_VAR,
  MIN_TAP_TARGET_PX,
  LABEL_RANK_BUS,
  hitRadiusPx,
  labelRank,
  labelZoomCurve,
  markerScaleAtZoom,
  thinMarkers,
  zoomScaledSize,
} from "@/lib/tfl/map-zoom-scale"

const LONDON_CENTER: [number, number] = [-0.128, 51.508]
const FALLBACK_ZOOM = 12
const SELECTED_ZOOM = MAP_SELECTED_ZOOM
const SEARCH_FIT_MAX_ZOOM = 17
const SOURCE_ID = "explorer-points"
const LAYER_ID = "explorer-points-circle"
/** Invisible circles under the station marks: a 44 px tap target at every zoom. */
const HIT_LAYER_ID = "explorer-points-hit"
/** The invisible circle round a station dot that takes the click (60 px across, so a near miss still lands). */
const STATION_HIT_RADIUS_PX = 30
const LABEL_LAYER_ID = "explorer-points-label"
const SELECTED_LABEL_LAYER_ID = "explorer-points-label-selected"
const SEARCH_SOURCE_ID = "explorer-search-circle"
const USER_RING_SOURCE_ID = "explorer-user-ring"
const USER_RING_FILL_ID = "explorer-user-ring-fill"
const USER_RING_LINE_ID = "explorer-user-ring-line"
const USER_DOT_SOURCE_ID = "explorer-user-dot"
const USER_DOT_LAYER_ID = "explorer-user-dot"
const USER_DOT_COLLISION_ID = "explorer-user-dot-collision"
const USER_LABEL_SOURCE_ID = "explorer-user-ring-label"
const USER_LABEL_LAYER_ID = "explorer-user-ring-label"
const USER_LABEL_PX = 12
const SEARCH_FILL_ID = "explorer-search-circle-fill"
const SEARCH_LINE_ID = "explorer-search-circle-line"
const BUS_RED = TFL_MODAL_COLOURS.buses.hex
const BUS_RED_DARK = "#ff4d3d"
const RAIL_SOURCE_ID = "explorer-rail-lines"
const RAIL_LAYER_ID = "explorer-rail-lines-core"
const ROUTE_SOURCE_ID = "explorer-river-routes"
const ROUTE_SOLID_LAYER_ID = "explorer-river-routes-solid"
const ROUTE_DASHED_LAYER_ID = "explorer-river-routes-dashed"
const ROUTE_ARROW_LAYER_ID = "explorer-river-routes-arrows"
/** The map's bus pin: the registry StopLetterBadge at `sm` (16 px), a little smaller than a station circle. */
const BUS_PIN_RADIUS = 8
const BUS_DOTS_SOURCE_ID = "explorer-bus-dots"
/** Bus tiers: dots out wide, letter pins, then direction arrows, then route chips. */
export const BUS_ARROW_MIN_ZOOM = 16
export const BUS_CHIPS_MIN_ZOOM = 17
/** From here a chip row has room for one more route. */
export const BUS_CHIPS_WIDE_MIN_ZOOM = 18
/** Route chips under a pin before the "+n" count: 2 at zoom 17, 3 from zoom 18. */
const BUS_CHIPS_MAX = 2
const BUS_CHIPS_WIDE_MAX = 3
const BUS_TIER_ATTR = "busTier"
/** Invisible boxes over bus pins (and their arrows), so names keep clear of them. */
const BUS_COLLISION_LAYER_ID = "explorer-bus-collision"
const BUS_COLLISION_PINNED_LAYER_ID = "explorer-bus-collision-pinned"
const BUS_PIN_BOX_IMAGE_ID = "explorer-bus-pin-box"
const BUS_ARROW_BOX_IMAGE_ID = "explorer-bus-arrow-box"
/** Invisible chip rows, placed after the names: a row shows only where MapLibre placed it. */
const BUS_CHIPS_LAYER_ID = "explorer-bus-chips-collision"
const BUS_CHIPS_WIDE_LAYER_ID = "explorer-bus-chips-wide-collision"
const busChipsImageId = (count: number) => `explorer-bus-chips-${count}`
/** Map chip: 4ch wide at 10 px plus its gap, and 14 px tall. */
const BUS_CHIP_W_PX = 26
const BUS_CHIP_H_PX = 14
/** The chip row's top, below the pin centre: the 16 px badge and its ring, plus a gap. */
const BUS_CHIPS_TOP_PX = 11
/** Arrow tip from the pin centre at the arrow tier (60% of the earlier 34 px). */
const BUS_ARROW_TIP_PX = 21
const BUS_DOTS_LAYER_ID = "explorer-bus-dots-circle"
/**
 * Bus dot radii, px. Fixed sizes: the station circle is now derived from the
 * label's x-height (STATION_MARK), so the dots no longer scale off it.
 * Light: 3 px across at z11 to 4 px at z14.
 */
export const BUS_DOT_R_MIN = 1.5
export const BUS_DOT_R_MAX = 2
/** Dark bus dot: one step larger (4 to 5 px across) so it reads on the dark base. */
export const BUS_DOT_R_DARK_MIN = 2
export const BUS_DOT_R_DARK_MAX = 2.5
/** Invisible box the size of a station circle: names give way to it. */
const STATION_COLLISION_IMAGE_ID = "explorer-station-collision"
const STATION_COLLISION_LAYER_ID = "explorer-points-collision"
const THINNED_STATE = "thinned"
const CYCLE_MARKER_SIZE = 32
const CYCLE_SELECTED_SIZE = 44
const MARKER_Z_SELECTED = "4"
const MARKER_Z_DEFAULT = "1"
/** Show Search here once this share of the viewport sits outside the result circle. */
const SEARCH_HERE_OUTSIDE_FRACTION = 0.4
/** The opt-in pill gives up waiting on a search after this long. */
const SEARCH_HERE_TIMEOUT_MS = 15_000
const VIEWPORT_SAMPLE_GRID = 12

/**
 * Lucide `mars` arrow (v1.31.0) — the male-symbol pointer outside the circle.
 * Circle is the stop-letter disc; this is only the protruding arrow.
 * Default Lucide orientation is NE; SVG rotates −45° so 0° is north.
 */
const LUCIDE_MARS_ARROW_PATHS = `
  <path d="M16 3h5v5"/>
  <path d="m21 3-6.75 6.75"/>
`

type ExplorerPointMapProps = {
  points: readonly ExplorerPoint[]
  selectedId?: string | null
  /**
   * Several chosen points, instead of `selectedId`. The rest of the bus and
   * cycle pins fade, and a click goes to the nearest pin where they overlap.
   * Keep the set stable between renders.
   */
  selectedIds?: ReadonlySet<string>
  /**
   * Station marks drawn like selected ones (the larger mark, its name always painted) without
   * being chosen: a typed search's results. Keep the set stable between renders.
   */
  emphasisIds?: ReadonlySet<string>
  /** The bus or cycle pin to raise, because its list row is under the pointer. */
  hoveredId?: string | null
  /** The bus or cycle pin under a mouse, or null. Never fires for touch. */
  onHoverChange?: (id: string | null) => void
  /** Bus and cycle pins with no live data: full strength, dashed outline. */
  unavailableIds?: ReadonlySet<string>
  /** Fit the points once, so later changes to them never move the camera. */
  fitOnce?: boolean
  /**
   * Return to a camera exactly as saved (centre, zoom, bearing, pitch), not a fit.
   * Moves when `flyToViewKey` changes.
   */
  flyToView?: Pick<MapView, "center" | "zoom" | "bearing" | "pitch">
  flyToViewKey?: number
  /** Centre the camera on a point (keeping the zoom), inside `fitPadding`. Moves when `key` changes. */
  centerOn?: { lat: number; lon: number; key: number; padding?: { top: number; right: number; bottom: number; left: number } }
  /** Bump to fly to the same `flyToBounds` again. */
  flyToKey?: number
  onSelect: (point: ExplorerPoint) => void
  className?: string
  /** Omit to hide the Search here control (Tube & rail catalog map). */
  /**
   * Resolves `false` when the search failed (the opt-in pill then offers it
   * again); anything else counts as run.
   */
  onSearchHere?: (center: {
    lat: number
    lon: number
  }) => void | boolean | Promise<void | boolean>
  searchRadiusMeters?: number
  searchHereLoading?: boolean
  /** Bump after a map-centre search so the camera fits the radius circle. */
  fitSearchKey?: number
  searchOrigin?: { lat: number; lon: number } | null
  /** Off: one finger pans, as on a full-screen map. Read once at mount. */
  cooperativeGestures?: boolean
  /** Off: bus stops show only their letter pin, no name label under it (stations keep theirs). Read once at mount. */
  busStopLabels?: boolean
  /** Where the map opens, with no animation. Read once at mount. */
  initialView?: { lat: number; lon: number; zoom?: number }
  /** The view once the map has loaded, then after every move. */
  onViewChange?: (view: MapView) => void
  /** Off: the map never moves to the selected point on its own. */
  followSelected?: boolean
  /**
   * Bus stops as tiny red dots in one circle layer, shown below `pinMinZoom` while the
   * bus pins are hidden: no labels, no taps. Positions are [lon, lat].
   */
  busDots?: readonly (readonly [number, number])[]
  /**
   * Draws every rail line (Tube, Overground, Elizabeth line, DLR and Tram centreline
   * GeoJSON, in line colours) under the pins. Read once at mount.
   */
  railLines?: boolean
  /** The zoom at which bus pins replace the dots. Read once at mount. */
  pinMinZoom?: number
  /** Bus pins that stay pins below `pinMinZoom` (the typed search's results). */
  alwaysPinIds?: ReadonlySet<string>
  /**
   * Once points with coordinates are ready, fit the camera to all of them
   * (no animation). Used by short Customise editor maps. Read when points change.
   */
  fitToPoints?: boolean
  /**
   * Fit the camera to this box (no animation) instead of every point.
   * Used by the River editor so the default view stays on the central Thames.
   */
  fitBounds?: { west: number; east: number; south: number; north: number }
  /**
   * Fly the camera to fit this box (animated unless reduced motion), once per
   * new box. While set it wins over `fitToPoints`, so a later points update
   * cannot pull the camera back. Used by "Near me" in the Customise editors.
   */
  flyToBounds?: { west: number; east: number; south: number; north: number }
  /**
   * "Near me": a red dot where you are and a 10-minute walk ring (800 m,
   * drawn on the ground so it scales with zoom), named on the ring only
   * where the name fits clear of the edges and the markers.
   */
  userLocation?: { lat: number; lon: number }
  /** Padding passed to fitBounds when `fitToPoints` or `fitBounds` is on. */
  fitPadding?:
    number | { top: number; right: number; bottom: number; left: number }
  /**
   * Fill for station-style circles on this map only. The River editor passes
   * the London River Services hex so piers are not tube-station black/white.
   */
  stationCircleFill?: string
  /**
   * Optional route polylines drawn under the markers. The River editor passes
   * one line per service; other maps omit this, so they stay unchanged.
   */
  routeLines?: readonly RiverRouteLine[]
  /** A hovering mouse over a route line: its `id`, then null when it leaves. */
  onRouteLineHover?: (id: string | null) => void
  /** A click or tap on a route line: its `id`. */
  onRouteLineSelect?: (id: string) => void
  /** Label drawn on the map instead of `point.name`. */
  pointLabel?: (point: ExplorerPoint) => string
  /**
   * Name priority on this map instead of the default (lower places first).
   * The River editor ranks termini and busier piers first.
   */
  pointLabelRank?: (point: ExplorerPoint) => number | undefined
  /**
   * Hide labels that would clip at the viewport edge, and let them flip around
   * the marker. Off on the search map so that view stays as approved.
   * Read once at mount.
   */
  symbolAvoidEdges?: boolean
  /**
   * Start MapLibre's compact attribution as the (i) button, still openable.
   * The default compact control begins expanded. Read once at mount.
   */
  collapseAttribution?: boolean
  /**
   * Corner for the +/- buttons. Editor maps put them bottom-right, above the
   * (i) credit, so a field over the top of the map keeps its full width.
   * Read once at mount.
   */
  zoomControlsAt?: "top-right" | "bottom-right"
  /**
   * Explorer bus tiers: route chips under each pin from BUS_CHIPS_MIN_ZOOM, and
   * names kept clear of pins and arrows. Arrows follow the bearing data alone.
   */
  busTiers?: boolean
  /**
   * The radius circle is an opt-in API call: a "Search the API here" pill at
   * the top shows only once the user has panned or zoomed, and goes once it
   * has run until the map moves again. The circle draws only round a search
   * the user ran.
   */
  searchHereOptIn?: boolean
}

export type MapView = {
  center: { lat: number; lon: number }
  bounds: { west: number; south: number; east: number; north: number }
  zoom: number
  bearing: number
  pitch: number
  /** True when a pan, pinch or zoom control by the user ended this move. */
  byUser: boolean
}

const viewOf = (map: maplibregl.Map, byUser: boolean): MapView => {
  const centre = map.getCenter()
  const bounds = map.getBounds()
  return {
    center: { lat: centre.lat, lon: centre.lng },
    bounds: {
      west: bounds.getWest(),
      south: bounds.getSouth(),
      east: bounds.getEast(),
      north: bounds.getNorth(),
    },
    zoom: map.getZoom(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
    byUser,
  }
}

type PointFeatureProperties = {
  id: string
  name: string
  selected: boolean
  marker: "bus" | "cycle" | "station"
  stopLetter: string
  bearing?: number
  /** Editor maps only: the side towards the frame's centre, tried first. */
  anchor?: string
  /** Editor maps only: which sides fit inside the frame (see applyEditorLabelPlacement). */
  anchorKey?: string
  /** Lower places first when names collide (labelRank). */
  labelRank: number
  /** A cycle dock thinned out of a crowded zoomed-out view: no name either. */
  thinned?: boolean
  /** A bus pin drawn at every zoom (alwaysPinIds), not only from the pin zoom. */
  pinned?: boolean
  /** Route chips this bus pin shows at zoom 17 (0: none). */
  chipCount?: number
  /** Route chips this bus pin shows from zoom 18 (0: none). */
  chipCountWide?: number
}

const prefersReducedMotion = (): boolean => {
  if (typeof window === "undefined") return false
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

const isBusPoint = (point: ExplorerPoint): boolean =>
  point.modes?.includes("bus") === true

const isCyclePoint = (point: ExplorerPoint): boolean =>
  point.kind === "bikePoint"

const emptyCollection = {
  type: "FeatureCollection" as const,
  features: [] as {
    type: "Feature"
    properties: Record<string, never>
    geometry: ReturnType<typeof circlePolygon>
  }[],
}

const searchCircleCollection = (
  lon: number,
  lat: number,
  radiusMeters: number
) => ({
  type: "FeatureCollection" as const,
  features: [
    {
      type: "Feature" as const,
      properties: {},
      geometry: circlePolygon(lon, lat, radiusMeters),
    },
  ],
})

const setSearchCircleData = (
  map: maplibregl.Map,
  lon: number | null,
  lat: number | null,
  radiusMeters: number
) => {
  const source = map.getSource(SEARCH_SOURCE_ID) as
    maplibregl.GeoJSONSource | undefined
  if (!source) return
  // For tests: whether a radius circle is drawn; nothing reads it to paint.
  const container = map.getContainer()
  if (lon == null || lat == null) {
    source.setData(emptyCollection)
    delete container.dataset.searchCircle
    return
  }
  source.setData(searchCircleCollection(lon, lat, radiusMeters))
  container.dataset.searchCircle = ""
}

const paintSearchCircle = (
  map: maplibregl.Map,
  options: {
    enabled: boolean
    previewAtCenter: boolean
    /** Opt-in maps: a circle only round a search the user ran. */
    optIn?: boolean
    searchOrigin: { lat: number; lon: number } | null | undefined
    points: readonly ExplorerPoint[]
    radiusMeters: number
  }
) => {
  if (!options.enabled) {
    setSearchCircleData(map, null, null, options.radiusMeters)
    return
  }
  if (options.optIn) {
    const origin = options.searchOrigin
    if (origin) setSearchCircleData(map, origin.lon, origin.lat, options.radiusMeters)
    else setSearchCircleData(map, null, null, options.radiusMeters)
    return
  }
  if (options.previewAtCenter) {
    const centre = map.getCenter()
    setSearchCircleData(map, centre.lng, centre.lat, options.radiusMeters)
    return
  }
  const origin = resultCircleOrigin(options.searchOrigin, options.points)
  if (!origin) {
    setSearchCircleData(map, null, null, options.radiusMeters)
    return
  }
  setSearchCircleData(map, origin.lon, origin.lat, options.radiusMeters)
}

const setMarkerZIndex = (element: HTMLElement, selected: boolean) => {
  element.style.zIndex = selected ? MARKER_Z_SELECTED : MARKER_Z_DEFAULT
}

/** How the pins are marked: chosen, faded (only with several chosen), no live data. */
type PinMarks = {
  selected: ReadonlySet<string>
  emphasis: ReadonlySet<string>
  multi: boolean
  unavailable: ReadonlySet<string>
}

const NO_IDS: ReadonlySet<string> = new Set()

/** Classes for the drawn part of a DOM pin, under the marker's `data-hovered`. */
const pinMarkClass = (id: string, marks: PinMarks) => {
  if (marks.unavailable.has(id))
    return "rounded-full outline-2 outline-dashed outline-foreground"
  return marks.multi && !marks.selected.has(id)
    ? "opacity-55 in-data-hovered:opacity-100"
    : ""
}

const pinIdOf = (target: EventTarget | null): string | null =>
  (target instanceof Element
    ? target.closest<HTMLElement>("[data-point-id]")
    : null
  )?.dataset.pointId ?? null

/** Pins overlap, and the top one is not always the one meant: the nearest centre wins. */
const nearestPinId = (
  markers: Iterable<readonly [string, HTMLElement]>,
  at: { clientX: number; clientY: number }
): string | null => {
  let best: { id: string; d: number } | null = null
  for (const [id, element] of markers) {
    if (element.style.display === "none") continue
    const box = element.getBoundingClientRect()
    const d = Math.hypot(
      box.left + box.width / 2 - at.clientX,
      box.top + box.height / 2 - at.clientY
    )
    if (d <= MIN_TAP_TARGET_PX && (!best || d < best.d)) best = { id, d }
  }
  return best?.id ?? null
}

const resultCircleOrigin = (
  searchOrigin: { lat: number; lon: number } | null | undefined,
  points: readonly ExplorerPoint[]
): { lat: number; lon: number } | null => searchOrigin ?? pointsCentroid(points)

const viewportSamplePoints = (
  map: maplibregl.Map,
  samples = VIEWPORT_SAMPLE_GRID
): { lat: number; lon: number }[] => {
  const width = map.getCanvas().clientWidth
  const height = map.getCanvas().clientHeight
  if (width < 2 || height < 2) return []
  const out: { lat: number; lon: number }[] = []
  for (let row = 0; row < samples; row++) {
    const y = ((row + 0.5) / samples) * height
    for (let col = 0; col < samples; col++) {
      const x = ((col + 0.5) / samples) * width
      const lngLat = map.unproject([x, y])
      out.push({ lat: lngLat.lat, lon: lngLat.lng })
    }
  }
  return out
}

const viewIsOutsideResultCircle = (
  map: maplibregl.Map,
  origin: { lat: number; lon: number } | null,
  radiusMeters: number
): boolean => {
  if (!origin) return true
  return (
    fractionOutsideCircle(viewportSamplePoints(map), {
      lat: origin.lat,
      lon: origin.lon,
      radiusMeters,
    }) > SEARCH_HERE_OUTSIDE_FRACTION
  )
}

const STATION_MARK = stationMarkerGeometry(STATION_LABEL_PX)
const STATION_MARK_SELECTED = stationMarkerGeometry(STATION_LABEL_SELECTED_PX)

/**
 * Tube interchange circle. Light: white disc, black ring. Dark: black disc,
 * white ring, matching TfL Go. Ring and diameter come from the label's
 * x-height (lib/tfl/map-marker-geometry.ts) and do not change with theme.
 */
const stationCirclePaint = (
  dark: boolean,
  fillOverride?: string,
  zoomScaled = false
) => {
  const { fill, stroke } = stationCircleColors(dark)
  const radius = [
    "case",
    ["boolean", ["get", "selected"], false],
    STATION_MARK_SELECTED.circleRadius,
    STATION_MARK.circleRadius,
  ]
  const ring = [
    "case",
    ["boolean", ["get", "selected"], false],
    STATION_MARK_SELECTED.ring,
    STATION_MARK.ring,
  ]
  // Zoomed out, radius and ring shrink together (the 1:6 ratio holds), then
  // stop at the curve's floor (lib/tfl/map-zoom-scale.ts).
  return {
    "circle-radius": zoomScaled ? zoomScaledSize(radius) : radius,
    "circle-color": fillOverride ?? fill,
    "circle-stroke-width": zoomScaled ? zoomScaledSize(ring) : ring,
    "circle-stroke-color": fillOverride ? "#ffffff" : stroke,
  } as maplibregl.CircleLayerSpecification["paint"]
}

/** Station marks: zoom-scaled unless the map paints its own circle fill (River piers stay as approved). */
const stationMarksZoomScaled = (stationFill?: string) =>
  stationFill === undefined

/**
 * Which labels win when they would overlap: lower keys place first.
 * Stations first, interchanges before single-line stations (more lines and
 * modes rank higher), then cycle docks, then bus stops. The selected label has
 * its own layer: it always shows, and the other names keep clear of it.
 */

const LABEL_SORT_KEY = [
  "coalesce",
  ["get", "labelRank"],
  LABEL_RANK_BUS,
] as unknown as maplibregl.ExpressionSpecification

const stationLabelPaint = (dark: boolean) =>
  ({
    "text-color": dark ? "#ffffff" : "#111827",
    "text-halo-color": dark ? "#111827" : "#ffffff",
    "text-halo-width": 1.6,
  }) as maplibregl.SymbolLayerSpecification["paint"]

/** Name offset from its mark's centre, ems, by marker kind. */
const LABEL_OFFSET_EM = {
  station: 1.15,
  bus: 1.5,
  cycle: 1.55,
  cycleSelected: 2.05,
} as const

const IS_SELECTED_CYCLE: maplibregl.ExpressionSpecification = [
  "all",
  ["==", ["get", "marker"], "cycle"],
  ["boolean", ["get", "selected"], false],
]

/**
 * Editor maps: the inward side first (so a name stays on the short frame),
 * then every other side, so a name that meets another name moves before it
 * hides. Offsets follow the marker kind, as `text-radial-offset` does.
 */
const editorAnchorOffsets = (): maplibregl.ExpressionSpecification => {
  const forInward = (inward: LabelAnchor) => [
    "case",
    IS_SELECTED_CYCLE,
    [
      "literal",
      editorLabelAnchorOffsets(
        anchorsFrom(inward),
        LABEL_OFFSET_EM.cycleSelected
      ),
    ],
    ["==", ["get", "marker"], "cycle"],
    [
      "literal",
      editorLabelAnchorOffsets(anchorsFrom(inward), LABEL_OFFSET_EM.cycle),
    ],
    ["==", ["get", "marker"], "bus"],
    [
      "literal",
      editorLabelAnchorOffsets(anchorsFrom(inward), LABEL_OFFSET_EM.bus),
    ],
    [
      "literal",
      editorLabelAnchorOffsets(anchorsFrom(inward), LABEL_OFFSET_EM.station),
    ],
  ]
  return [
    "match",
    ["coalesce", ["get", "anchor"], "top"],
    "left",
    forInward("left"),
    "right",
    forInward("right"),
    "bottom",
    forInward("bottom"),
    forInward("top"),
  ] as unknown as maplibregl.ExpressionSpecification
}

/** Names shrink with their marks down to LABEL_MIN_PX, never smaller. */
const LABEL_CURVE = labelZoomCurve(STATION_LABEL_PX)

const labelLayout = (
  selected: boolean,
  avoidEdges = false,
  zoomScaled = false,
  chosenOutranksChips = false
): maplibregl.SymbolLayerSpecification["layout"] => ({
  "text-field": ["coalesce", ["get", "name"], ""],
  "text-font": ["Noto Sans Regular"],
  "text-size": zoomScaled
    ? (zoomScaledSize(
        selected ? STATION_LABEL_SELECTED_PX : STATION_LABEL_PX,
        LABEL_CURVE
      ) as maplibregl.ExpressionSpecification)
    : selected
      ? STATION_LABEL_SELECTED_PX
      : STATION_LABEL_PX,
  ...(selected ? {} : { "symbol-sort-key": LABEL_SORT_KEY }),
  // Below the mark first, then above, left, right and the corners: a name hides only
  // when every side meets another name or a station circle.
  ...(avoidEdges
    ? {
        "text-variable-anchor-offset": editorAnchorOffsets(),
        "symbol-avoid-edges": true,
      }
    : {
        "text-variable-anchor": [
          "top",
          "bottom",
          "left",
          "right",
          "top-left",
          "top-right",
          "bottom-left",
          "bottom-right",
        ] as LabelAnchor[],
        "text-radial-offset": [
          "case",
          IS_SELECTED_CYCLE,
          LABEL_OFFSET_EM.cycleSelected,
          ["==", ["get", "marker"], "cycle"],
          LABEL_OFFSET_EM.cycle,
          ["==", ["get", "marker"], "bus"],
          LABEL_OFFSET_EM.bus,
          LABEL_OFFSET_EM.station,
        ] as maplibregl.ExpressionSpecification,
      }),
  "text-justify": "auto",
  "text-max-width": 8,
  "text-padding": 1,
  "text-optional": !selected,
  // The chosen name always shows. It still takes its place in the collision
  // index, so every other name keeps clear of it, except on the bus map, where
  // route chips sit by the stop and must not give way to its name.
  "text-allow-overlap": selected,
  "text-ignore-placement": selected && chosenOutranksChips,
})

const searchCirclePaint = (dark: boolean) => {
  const ink = dark ? "#ffffff" : "#111827"
  return {
    fill: {
      "fill-color": ink,
      "fill-opacity": 0.07,
    } satisfies maplibregl.FillLayerSpecification["paint"],
    line: {
      "line-color": ink,
      "line-opacity": 0.45,
      "line-width": 1.5,
      "line-dasharray": [2, 1.5],
    } satisfies maplibregl.LineLayerSpecification["paint"],
  }
}

const STATION_ONLY: maplibregl.FilterSpecification = [
  "==",
  ["get", "marker"],
  "station",
]

/** A transparent square the size of an unselected station circle. */
const addStationCollisionImage = (map: maplibregl.Map) => {
  if (map.hasImage(STATION_COLLISION_IMAGE_ID)) return
  const px = Math.ceil(STATION_MARK.outerRadius * 2)
  map.addImage(STATION_COLLISION_IMAGE_ID, {
    width: px,
    height: px,
    data: new Uint8Array(px * px * 4),
  })
}

/** A transparent image: a collision box only. */
const addBlankImage = (
  map: maplibregl.Map,
  id: string,
  width: number,
  height: number
) => {
  if (map.hasImage(id)) return
  map.addImage(id, {
    width,
    height,
    data: new Uint8Array(width * height * 4),
  })
}

const BUS_PIN_BOX_PX = BUS_PIN_RADIUS * 2 + 3
const BUS_ARROW_BOX = { width: 18, height: BUS_ARROW_TIP_PX + BUS_PIN_BOX_PX / 2 }

/** Bus pins in view at this zoom: every one from the pin zoom, else the pinned ones. */
const busCollisionLayout = (): maplibregl.SymbolLayerSpecification["layout"] => ({
  // The badge, and from the arrow zoom the badge plus its arrow, turned to the bearing.
  "icon-image": [
    "step",
    ["zoom"],
    BUS_PIN_BOX_IMAGE_ID,
    BUS_ARROW_MIN_ZOOM,
    ["case", ["has", "bearing"], BUS_ARROW_BOX_IMAGE_ID, BUS_PIN_BOX_IMAGE_ID],
  ] as maplibregl.ExpressionSpecification,
  "icon-offset": [
    "step",
    ["zoom"],
    ["literal", [0, 0]],
    BUS_ARROW_MIN_ZOOM,
    [
      "case",
      ["has", "bearing"],
      ["literal", [0, BUS_PIN_BOX_PX / 2 - BUS_ARROW_BOX.height / 2]],
      ["literal", [0, 0]],
    ],
  ] as maplibregl.ExpressionSpecification,
  "icon-rotate": ["coalesce", ["get", "bearing"], 0],
  "icon-rotation-alignment": "map",
  "icon-padding": 0,
  "icon-allow-overlap": true,
  "icon-ignore-placement": false,
})

/**
 * Bus tiers (Explorer): invisible boxes over each pin and its arrow, placed
 * before every name so names never run into a pin; and invisible chip rows
 * placed after the names, so a chip row yields to a name and drops whole.
 */
const BUS_ONLY: maplibregl.FilterSpecification = ["==", ["get", "marker"], "bus"]

/**
 * Invisible chip rows (Explorer), placed after the names so a row yields to a
 * name and drops whole: one layer for zoom 17's row, one for zoom 18's.
 */
const addBusChipLayers = (map: maplibregl.Map) => {
  for (let count = 1; count <= BUS_CHIPS_WIDE_MAX + 1; count++)
    addBlankImage(map, busChipsImageId(count), count * BUS_CHIP_W_PX, BUS_CHIP_H_PX)
  const tiers = [
    [BUS_CHIPS_LAYER_ID, "chipCount", BUS_CHIPS_MIN_ZOOM, BUS_CHIPS_WIDE_MIN_ZOOM],
    [BUS_CHIPS_WIDE_LAYER_ID, "chipCountWide", BUS_CHIPS_WIDE_MIN_ZOOM, 24],
  ] as const
  for (const [id, count, minzoom, maxzoom] of tiers) {
    if (map.getLayer(id)) continue
    map.addLayer(
      {
        id,
        type: "symbol",
        source: SOURCE_ID,
        minzoom,
        maxzoom,
        filter: ["all", BUS_ONLY, [">", ["coalesce", ["get", count], 0], 0]],
        layout: {
          "icon-image": [
            "concat",
            "explorer-bus-chips-",
            ["to-string", ["get", count]],
          ] as maplibregl.ExpressionSpecification,
          "icon-offset": [0, BUS_CHIPS_TOP_PX + BUS_CHIP_H_PX / 2],
          "icon-padding": 1,
          "symbol-avoid-edges": true,
          "icon-allow-overlap": false,
          "icon-ignore-placement": false,
          "symbol-sort-key": ["case", ["boolean", ["get", "selected"], false], 0, 1],
        },
        // The image is clear; a visible layer is what queryRenderedFeatures reports as placed.
        paint: { "icon-opacity": 1 },
      },
      map.getLayer(LABEL_LAYER_ID) ? LABEL_LAYER_ID : undefined
    )
  }
}

/**
 * Invisible boxes over each bus pin and its arrow, placed before every name,
 * so a name never runs into a pin. On every map with bus pins.
 */
const addBusPinCollisionLayers = (map: maplibregl.Map, pinMinZoom?: number) => {
  addBlankImage(map, BUS_PIN_BOX_IMAGE_ID, BUS_PIN_BOX_PX, BUS_PIN_BOX_PX)
  addBlankImage(
    map,
    BUS_ARROW_BOX_IMAGE_ID,
    BUS_ARROW_BOX.width,
    Math.ceil(BUS_ARROW_BOX.height)
  )
  const bus = BUS_ONLY
  if (!map.getLayer(BUS_COLLISION_LAYER_ID)) {
    map.addLayer({
      id: BUS_COLLISION_LAYER_ID,
      type: "symbol",
      source: SOURCE_ID,
      ...(pinMinZoom !== undefined ? { minzoom: pinMinZoom } : {}),
      filter: bus,
      layout: busCollisionLayout(),
      paint: { "icon-opacity": 0 },
    })
  }
  if (pinMinZoom !== undefined && !map.getLayer(BUS_COLLISION_PINNED_LAYER_ID)) {
    map.addLayer({
      id: BUS_COLLISION_PINNED_LAYER_ID,
      type: "symbol",
      source: SOURCE_ID,
      maxzoom: pinMinZoom,
      filter: ["all", bus, ["boolean", ["get", "pinned"], false]],
      layout: busCollisionLayout(),
      paint: { "icon-opacity": 0 },
    })
  }
}

const addExplorerLayers = (
  map: maplibregl.Map,
  dark: boolean,
  busLabels = true,
  pinMinZoom?: number,
  avoidEdges = false,
  stationFill?: string,
  busTiers = false
) => {
  if (!map.getSource(SEARCH_SOURCE_ID)) {
    map.addSource(SEARCH_SOURCE_ID, {
      type: "geojson",
      data: emptyCollection,
    })
  }
  if (!map.getSource(SOURCE_ID)) {
    map.addSource(SOURCE_ID, {
      type: "geojson",
      data: emptyCollection,
      // String ids as feature ids, so a thinned dock's name can be hidden by state.
      promoteId: "id",
    })
  }

  const searchPaint = searchCirclePaint(dark)
  if (!map.getLayer(SEARCH_FILL_ID)) {
    map.addLayer({
      id: SEARCH_FILL_ID,
      type: "fill",
      source: SEARCH_SOURCE_ID,
      paint: searchPaint.fill,
    })
  }
  if (!map.getLayer(SEARCH_LINE_ID)) {
    map.addLayer({
      id: SEARCH_LINE_ID,
      type: "line",
      source: SEARCH_SOURCE_ID,
      paint: searchPaint.line,
    })
  }

  if (!map.getSource(BUS_DOTS_SOURCE_ID)) {
    map.addSource(BUS_DOTS_SOURCE_ID, {
      type: "geojson",
      data: emptyCollection,
    })
  }
  if (pinMinZoom !== undefined && !map.getLayer(BUS_DOTS_LAYER_ID)) {
    // Every stop in view, one plain dot each at its real position. Added
    // before the station circles and names, so they always draw on top.
    map.addLayer({
      id: BUS_DOTS_LAYER_ID,
      type: "circle",
      source: BUS_DOTS_SOURCE_ID,
      maxzoom: pinMinZoom,
      paint: {
        // Scales with zoom from z14 down to z11, then holds (BUS_DOT_R_*);
        // dark is larger and brighter with a thin light halo.
        "circle-radius": dark
          ? [
              "interpolate",
              ["linear"],
              ["zoom"],
              11,
              BUS_DOT_R_DARK_MIN,
              14,
              BUS_DOT_R_DARK_MAX,
            ]
          : [
              "interpolate",
              ["linear"],
              ["zoom"],
              11,
              BUS_DOT_R_MIN,
              14,
              BUS_DOT_R_MAX,
            ],
        "circle-color": dark ? BUS_RED_DARK : BUS_RED,
        "circle-stroke-width": dark ? 0.75 : 0.5,
        "circle-stroke-color": dark ? "rgba(255,255,255,0.6)" : "#ffffff",
      },
    })
  }

  const zoomScaled = stationMarksZoomScaled(stationFill)

  if (!map.getLayer(HIT_LAYER_ID)) {
    map.addLayer({
      id: HIT_LAYER_ID,
      type: "circle",
      source: SOURCE_ID,
      filter: STATION_ONLY,
      paint: {
        "circle-radius": Math.max(
          hitRadiusPx(STATION_MARK_SELECTED.outerRadius),
          STATION_HIT_RADIUS_PX
        ),
        "circle-color": "#000000",
        "circle-opacity": 0,
        "circle-stroke-width": 0,
      },
    })
  }

  if (!map.getLayer(LAYER_ID)) {
    map.addLayer({
      id: LAYER_ID,
      type: "circle",
      source: SOURCE_ID,
      filter: ["==", ["get", "marker"], "station"],
      paint: stationCirclePaint(dark, stationFill, zoomScaled),
      layout: {
        "circle-sort-key": [
          "case",
          ["boolean", ["get", "selected"], false],
          1,
          0,
        ],
      },
    })
  }

  if (!map.getLayer(LABEL_LAYER_ID)) {
    map.addLayer({
      id: LABEL_LAYER_ID,
      type: "symbol",
      source: SOURCE_ID,
      filter: busLabels
        ? ["!", ["boolean", ["get", "selected"], false]]
        : ["all", STATION_ONLY, ["!", ["boolean", ["get", "selected"], false]]],
      layout: labelLayout(false, avoidEdges, zoomScaled),
      paint: {
        ...stationLabelPaint(dark),
        // A dock thinned out of a crowded view takes its name with it.
        "text-opacity": [
          "case",
          ["boolean", ["feature-state", THINNED_STATE], false],
          0,
          1,
        ],
      },
    })
  }

  if (!map.getLayer(SELECTED_LABEL_LAYER_ID)) {
    map.addLayer({
      id: SELECTED_LABEL_LAYER_ID,
      type: "symbol",
      source: SOURCE_ID,
      filter: busLabels
        ? ["boolean", ["get", "selected"], false]
        : ["all", STATION_ONLY, ["boolean", ["get", "selected"], false]],
      layout: labelLayout(true, avoidEdges, zoomScaled, busTiers),
      paint: {
        ...stationLabelPaint(dark),
        "text-halo-width": 2,
      },
    })
  }

  // Top layer, so it places first: an invisible box over every station circle
  // that is always placed and blocks what comes after it, so another stop's
  // name never covers a station. River piers keep their look.
  if (zoomScaled && !map.getLayer(STATION_COLLISION_LAYER_ID)) {
    addStationCollisionImage(map)
    map.addLayer({
      id: STATION_COLLISION_LAYER_ID,
      type: "symbol",
      source: SOURCE_ID,
      filter: STATION_ONLY,
      layout: {
        "icon-image": STATION_COLLISION_IMAGE_ID,
        "icon-size": zoomScaledSize([
          "case",
          ["boolean", ["get", "selected"], false],
          STATION_MARK_SELECTED.outerRadius / STATION_MARK.outerRadius,
          1,
        ]) as maplibregl.ExpressionSpecification,
        "icon-padding": 0,
        "icon-allow-overlap": true,
        "icon-ignore-placement": false,
      },
      paint: { "icon-opacity": 0 },
    })
  }
  addBusPinCollisionLayers(map, pinMinZoom)
  if (busTiers) addBusChipLayers(map)
}

/**
 * One tap, one point: the station whose centre is nearest the tap among the
 * 44 px hit circles under it, else a placed name label. Hidden labels are not
 * placed, so they take no taps.
 */
const pointIdAtTap = (
  map: maplibregl.Map,
  at: maplibregl.Point
): string | undefined => {
  const layers = [HIT_LAYER_ID, SELECTED_LABEL_LAYER_ID, LABEL_LAYER_ID].filter(
    (id) => map.getLayer(id)
  )
  if (layers.length === 0) return undefined
  const features = map.queryRenderedFeatures(at, { layers })
  let nearest: { id: string; d: number } | undefined
  const live = features.filter((feature) => !feature.state?.[THINNED_STATE])
  for (const feature of live) {
    if (feature.layer.id !== HIT_LAYER_ID) continue
    if (feature.geometry.type !== "Point") continue
    const id = feature.properties?.id as string | undefined
    if (!id) continue
    const [lon, lat] = feature.geometry.coordinates as [number, number]
    const centre = map.project([lon, lat])
    const d = Math.hypot(centre.x - at.x, centre.y - at.y)
    if (!nearest || d < nearest.d) nearest = { id, d }
  }
  if (nearest) return nearest.id
  return live.find((feature) => feature.properties?.id)?.properties?.id as
    string | undefined
}

const selectPointFromEvent = (
  event: maplibregl.MapMouseEvent,
  points: readonly ExplorerPoint[],
  onSelect: (point: ExplorerPoint) => void
) => {
  const id = pointIdAtTap(event.target, event.point)
  if (!id) return false
  const point = points.find((entry) => entry.id === id)
  if (!point) return false
  onSelect(point)
  return true
}

const toExplorerGeojson = (
  points: readonly ExplorerPoint[],
  marks: PinMarks,
  pointLabel?: (point: ExplorerPoint) => string,
  pointLabelRank?: (point: ExplorerPoint) => number | undefined,
  alwaysPinIds?: ReadonlySet<string>,
  routeChips = false
) => ({
  type: "FeatureCollection" as const,
  features: points
    .filter(
      (point) => typeof point.lat === "number" && typeof point.lon === "number"
    )
    .map((point) => {
      const bus = isBusPoint(point)
      const cycle = isCyclePoint(point)
      const marker = bus ? "bus" : cycle ? "cycle" : "station"
      const properties: PointFeatureProperties = {
        id: point.id,
        name: pointLabel ? pointLabel(point) : point.name,
        selected: marks.selected.has(point.id) || marks.emphasis.has(point.id),
        marker,
        stopLetter: bus ? (point.stopLetter ?? "") : "",
        labelRank: pointLabelRank?.(point) ?? labelRank({ ...point, marker }),
      }
      if (bus && point.compassBearingDegrees !== undefined) {
        properties.bearing = point.compassBearingDegrees
      }
      if (bus) {
        properties.pinned = alwaysPinIds?.has(point.id) === true
        properties.chipCount = routeChips
          ? chipRow(point.lineIds, BUS_CHIPS_MAX).length
          : 0
        properties.chipCountWide = routeChips
          ? chipRow(point.lineIds, BUS_CHIPS_WIDE_MAX).length
          : 0
      }
      return {
        type: "Feature" as const,
        id: point.id,
        properties,
        geometry: {
          type: "Point" as const,
          coordinates: [point.lon!, point.lat!] as [number, number],
        },
      }
    }),
})

/**
 * DOM markers read the zoom scale from one CSS variable on the map container,
 * so a zoom writes one style, and only when the quantised step changes.
 */
const applyMarkerScale = (map: maplibregl.Map, container: HTMLElement) => {
  const next = String(markerScaleAtZoom(map.getZoom()))
  if (container.style.getPropertyValue(MARKER_SCALE_VAR) === next) return
  container.style.setProperty(MARKER_SCALE_VAR, next)
}

/** Inline style for the drawn part of a DOM marker: scaled about its centre, taps ignored (the hit box is its unscaled parent). */
const SCALED_MARK_STYLE = `transform: scale(var(${MARKER_SCALE_VAR}, 1)); transform-origin: center;`

/** React roots of the bus pins' StopLetterBadges, unmounted when the marker goes. */
const busPinRoots = new WeakMap<HTMLElement, Root>()

const removeBusMarker = (marker: maplibregl.Marker) => {
  const el = marker.getElement()
  marker.remove()
  const root = busPinRoots.get(el)
  if (root) queueMicrotask(() => root.unmount())
}

/** Approximate box of a station label placed below its circle (`text-variable-anchor` top). */
const stationLabelBox = (
  x: number,
  y: number,
  name: string,
  px: number
): Obstacle => {
  const ems = name.length * 0.56
  const width = Math.min(ems, 8) * px
  const lines = Math.max(1, Math.ceil(ems / 8))
  const top = y + 1.15 * px - 0.2 * px
  return {
    kind: "rect",
    left: x - width / 2,
    right: x + width / 2,
    top,
    bottom: top + lines * 1.2 * px,
  }
}

/**
 * Keeps every visible bus pin readable: pins that would overlap each other, a
 * station circle or a station name are nudged apart on screen (spreadDiscs).
 */
const spreadBusPins = (
  map: maplibregl.Map,
  markers: Map<string, maplibregl.Marker>,
  points: readonly ExplorerPoint[]
) => {
  const discs: Disc[] = []
  const scale = markerScaleAtZoom(map.getZoom())
  for (const [id, marker] of markers) {
    if (marker.getElement().style.display === "none") {
      marker.setOffset([0, 0])
      continue
    }
    const at = map.project(marker.getLngLat())
    discs.push({ id, x: at.x, y: at.y, r: BUS_PIN_RADIUS * scale })
  }
  if (discs.length === 0) return
  const obstacles: Obstacle[] = []
  for (const point of points) {
    if (isBusPoint(point) || isCyclePoint(point)) continue
    if (typeof point.lat !== "number" || typeof point.lon !== "number") continue
    const at = map.project([point.lon, point.lat])
    obstacles.push({
      kind: "circle",
      x: at.x,
      y: at.y,
      r: STATION_MARK.outerRadius * scale,
    })
    if (point.name)
      obstacles.push(
        stationLabelBox(at.x, at.y, point.name, STATION_LABEL_PX * scale)
      )
  }
  const offsets = spreadDiscs(discs, obstacles)
  for (const [id, { dx, dy }] of offsets) markers.get(id)?.setOffset([dx, dy])
}

/** Route codes in board order: at most `max` of them, then a "+n" count. */
const chipRow = (
  lineIds: readonly string[] | undefined,
  max: number
): string[] => {
  const routes = [...new Set(lineIds ?? [])]
    .map((id) => id.toUpperCase())
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
  if (routes.length <= max + 1) return routes
  return [...routes.slice(0, max), `+${routes.length - max}`]
}

/** The zoom tier on the map container: CSS shows each pin's arrow and chips from it. */
const applyBusTier = (map: maplibregl.Map, container: HTMLElement) => {
  const zoom = map.getZoom()
  const next =
    zoom >= BUS_CHIPS_WIDE_MIN_ZOOM
      ? "chips-wide"
      : zoom >= BUS_CHIPS_MIN_ZOOM
      ? "chips"
      : zoom >= BUS_ARROW_MIN_ZOOM
        ? "arrow"
        : "pin"
  if (container.dataset[BUS_TIER_ATTR] !== next)
    container.dataset[BUS_TIER_ATTR] = next
}

const createBusStopMarkerElement = (
  point: ExplorerPoint,
  marks: PinMarks,
  onSelect: (point: ExplorerPoint, event: MouseEvent) => void,
  routeChips = false
): HTMLButtonElement => {
  const selected = marks.selected.has(point.id)
  const button = document.createElement("button")
  button.type = "button"
  button.dataset.pointId = point.id
  // The button is the unscaled 44 px tap target; the pin and arrow inside it
  // keep their 36 px box and shrink with zoom.
  button.className =
    "relative flex cursor-pointer items-center justify-center overflow-visible border-0 bg-transparent p-0"
  button.style.width = `${MIN_TAP_TARGET_PX}px`
  button.style.height = `${MIN_TAP_TARGET_PX}px`
  const mark = document.createElement("span")
  mark.className = cn(
    "pointer-events-none relative flex size-9 items-center justify-center overflow-visible",
    pinMarkClass(point.id, marks)
  )
  mark.setAttribute("style", SCALED_MARK_STYLE)
  button.append(mark)
  const letter = point.stopLetter ?? ""
  button.setAttribute(
    "aria-label",
    [
      point.name,
      letter ? `stop ${letter}` : null,
      towardsText(point.towards),
      marks.multi && selected ? "on the board" : null,
    ]
      .filter(Boolean)
      .join(", ")
  )

  if (point.compassBearingDegrees !== undefined) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
    svg.setAttribute("viewBox", "0 0 24 24")
    svg.setAttribute("aria-hidden", "true")
    // From BUS_ARROW_MIN_ZOOM only, at 60% of its first size.
    svg.setAttribute(
      "class",
      "pointer-events-none absolute inset-0 hidden overflow-visible in-data-[bus-tier=arrow]:block in-data-[bus-tier=chips]:block in-data-[bus-tier=chips-wide]:block"
    )
    svg.dataset.busArrow = ""
    svg.style.transform = `rotate(${point.compassBearingDegrees}deg)`
    svg.innerHTML = `
      <g transform="translate(12,12) rotate(-45) scale(0.87) translate(-10,-14)" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <g stroke="#ffffff" stroke-width="3.25">${LUCIDE_MARS_ARROW_PATHS}</g>
        <g stroke="${BUS_RED}" stroke-width="2">${LUCIDE_MARS_ARROW_PATHS}</g>
      </g>
    `
    mark.append(svg)
  }

  // The registry StopLetterBadge (always a true circle), not a DOM copy of it.
  const pin = document.createElement("span")
  pin.className = "relative z-1 inline-flex"
  mark.append(pin)
  const root = createRoot(pin)
  root.render(
    <StopLetterBadge
      letter={letter}
      size="sm"
      className={cn(
        "shadow-[0_0_0_1.5px_white]",
        "in-data-hovered:ring-2 in-data-hovered:ring-foreground",
        selected && "ring-2 ring-foreground"
      )}
    />
  )
  busPinRoots.set(button, root)

  // Square chips (never pills) under the pin: 2 and a count at zoom 17, 3 and a
  // count from zoom 18, each row only where MapLibre placed it clear of names
  // and pins, and kept inside the map (placeBusChips).
  const rows = routeChips
    ? ([
        [BUS_CHIPS_MAX, "in-data-[bus-tier=chips]:data-placed:flex"],
        [BUS_CHIPS_WIDE_MAX, "in-data-[bus-tier=chips-wide]:data-placed:flex"],
      ] as const)
    : []
  for (const [max, shown] of rows) {
    const chips = chipRow(point.lineIds, max)
    if (chips.length === 0) continue
    const row = document.createElement("span")
    row.dataset.busChips = String(max)
    row.setAttribute("aria-hidden", "true")
    row.className = cn(
      "pointer-events-none absolute left-1/2 hidden -translate-x-1/2 gap-0.5",
      shown
    )
    row.style.top = `calc(50% + ${BUS_CHIPS_TOP_PX}px)`
    for (const route of chips) {
      const chip = document.createElement("span")
      chip.className =
        "inline-flex h-3.5 w-[4ch] items-center justify-center rounded-none text-[10px] leading-none font-bold text-white tabular-nums shadow-[0_0_0_1px_white] dark:shadow-[0_0_0_1px_black]"
      chip.style.backgroundColor = route.startsWith("+")
        ? "oklch(0.45 0 0)"
        : BUS_RED
      chip.textContent = route
      row.append(chip)
    }
    button.append(row)
  }

  button.addEventListener("click", (event) => {
    event.stopPropagation()
    onSelect(point, event)
  })
  return button
}

type RailLines = {
  type: "FeatureCollection"
  features: { properties?: { color?: string } | null }[]
}

let railLinesLoad: Promise<RailLines | null> | undefined
const fetchLines = (url: string): Promise<RailLines["features"]> =>
  fetch(url)
    .then((res) => (res.ok ? res.json() : null))
    .then(
      (bundle: { lines?: RailLines } | null) => bundle?.lines?.features ?? []
    )

/**
 * Every rail mode's centreline, bottom to top in TRANSIT_GEOMETRY_PUBLIC_ASSETS order.
 * Not only the Tube: a station like Blackhorse Road is Overground and Tube, and both
 * lines must show. A mode that fails to load is left out; all failing retries next time.
 */
const loadRailLines = () =>
  (railLinesLoad ??= Promise.all(
    TRANSIT_GEOMETRY_PUBLIC_ASSETS.map((asset) =>
      fetchLines(asset.url).catch(() => [] as RailLines["features"])
    )
  ).then((modes) => {
    const features = modes.flat()
    if (features.length === 0) {
      railLinesLoad = undefined
      return null
    }
    return { type: "FeatureCollection" as const, features }
  }))

/** Thin rail lines in their line colours: the zoomed-out map's frame of reference. */
const addRailLines = (
  map: maplibregl.Map,
  lines: RailLines | null,
  dark: boolean
) => {
  if (!lines || map.getLayer(RAIL_LAYER_ID)) return
  const data = {
    type: "FeatureCollection" as const,
    features: lines.features.map((feature) => {
      const colour = feature.properties?.color
      return colour
        ? {
            ...feature,
            properties: {
              ...feature.properties,
              color: mapLineColorForBasemap(colour, dark),
            },
          }
        : feature
    }),
  }
  if (!map.getSource(RAIL_SOURCE_ID)) {
    map.addSource(RAIL_SOURCE_ID, {
      type: "geojson",
      data: data as unknown as GeoJSON.FeatureCollection,
    })
  }
  map.addLayer(
    {
      id: RAIL_LAYER_ID,
      type: "line",
      source: RAIL_SOURCE_ID,
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": ["coalesce", ["get", "color"], "#0019A8"],
        "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1, 14, 2.5],
        "line-opacity": 0.85,
      },
    },
    map.getLayer(SEARCH_FILL_ID) ? SEARCH_FILL_ID : undefined
  )
}

/** Halo behind arrows and labels, so they read on the route line. */
const routeArrowHalo = (dark: boolean) => (dark ? "#111827" : "#ffffff")

const routeArrowImageId = (color: string, dark: boolean, oneWay = false) =>
  `river-route-arrow${oneWay ? "-one-way" : ""}-${dark ? "dark" : "light"}-${color}`

/** Route line width by zoom, from the shared river width stops. */
const ROUTE_LINE_WIDTH: maplibregl.ExpressionSpecification = [
  "interpolate",
  ["linear"],
  ["zoom"],
  ...RIVER_ROUTE_WIDTH_STOPS.flat(),
] as unknown as maplibregl.ExpressionSpecification

/**
 * Screen-space parallel offset for routes that share the river centreline:
 * `side` (-1, 0 or 1) times half a line plus half the gap at each width stop,
 * so two routes run side by side with an even gap and never overlap.
 */
const ROUTE_LINE_OFFSET: maplibregl.ExpressionSpecification = [
  "interpolate",
  ["linear"],
  ["zoom"],
  ...RIVER_ROUTE_WIDTH_STOPS.flatMap(([zoom, width]) => [
    zoom,
    ["*", ["get", "side"], riverParallelOffsetPx(width)],
  ]),
] as unknown as maplibregl.ExpressionSpecification

/** The same offset for arrows, which MapLibre turns with the icon (+y is right of travel). */
const ROUTE_ARROW_OFFSET: maplibregl.ExpressionSpecification = [
  "interpolate",
  ["linear"],
  ["zoom"],
  ...RIVER_ROUTE_WIDTH_STOPS.flatMap(([zoom, width]) => [
    zoom,
    [
      "case",
      ["<", ["get", "side"], 0],
      ["literal", [0, -riverParallelOffsetPx(width)]],
      [">", ["get", "side"], 0],
      ["literal", [0, riverParallelOffsetPx(width)]],
      ["literal", [0, 0]],
    ],
  ]),
] as unknown as maplibregl.ExpressionSpecification

const ROUTE_ARROW_RATIO = 2

/**
 * One route arrow: two small chevrons along +x, one pointing back and one
 * forward (ROUTE_ARROW_CHEVRONS), so every arrow reads as two-way travel.
 * `oneWay` draws one forward chevron, for piers served in one direction only.
 * In `color`, with a halo so it reads on the route line.
 */
const addRouteArrowImage = (
  map: maplibregl.Map,
  color: string,
  dark: boolean,
  oneWay = false
) => {
  const id = routeArrowImageId(color, dark, oneWay)
  if (map.hasImage(id) || typeof document === "undefined") return
  const { width, height } = ROUTE_ARROW_SIZE
  const canvas = document.createElement("canvas")
  canvas.width = width * ROUTE_ARROW_RATIO
  canvas.height = height * ROUTE_ARROW_RATIO
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  ctx.scale(ROUTE_ARROW_RATIO, ROUTE_ARROW_RATIO)
  ctx.lineCap = "round"
  ctx.lineJoin = "round"
  const chevrons = () => {
    // A one-way arrow is a single forward chevron in the middle.
    const marks = oneWay
      ? [{ tipX: width / 2 + 1.75, direction: 1 }]
      : ROUTE_ARROW_CHEVRONS
    for (const { tipX, direction } of marks) {
      ctx.beginPath()
      ctx.moveTo(tipX - direction * 3.5, height / 2 - 3)
      ctx.lineTo(tipX, height / 2)
      ctx.lineTo(tipX - direction * 3.5, height / 2 + 3)
      ctx.stroke()
    }
  }
  ctx.strokeStyle = routeArrowHalo(dark)
  ctx.lineWidth = 4
  chevrons()
  ctx.strokeStyle = color
  ctx.lineWidth = 1.75
  chevrons()
  map.addImage(id, ctx.getImageData(0, 0, canvas.width, canvas.height), {
    pixelRatio: ROUTE_ARROW_RATIO,
  })
}

const routeLinesData = (lines: readonly RiverRouteLine[], dark: boolean) => ({
  type: "FeatureCollection" as const,
  features: lines.flatMap((line) => {
    const color = mapLineColorForBasemap(line.color, dark)
    const route = {
      type: "Feature" as const,
      properties: {
        id: line.id,
        kind: "line",
        color,
        dash: line.dashed ? "yes" : "no",
        side: line.side ?? 0,
      },
      geometry: {
        type: "LineString" as const,
        coordinates: line.coordinates.map((point) => [point[0], point[1]]),
      },
    }
    if (line.arrows === false) return [route]
    const arrows = routeArrowPoints(line.coordinates, undefined, {
      phase: line.arrowPhase,
      grid: line.arrowGrid,
      oneWayPiers: line.oneWayPiers,
    }).map((point) => ({
      type: "Feature" as const,
      properties: {
        id: line.id,
        kind: "arrow",
        color,
        oneWay: point.oneWay === true,
        arrow: routeArrowImageId(color, dark, point.oneWay === true),
        rotate: point.rotate,
        level: point.level,
        dash: "no",
        side: line.side ?? 0,
      },
      geometry: {
        type: "Point" as const,
        coordinates: [point.coordinate[0], point.coordinate[1]],
      },
    }))
    return [route, ...arrows]
  }),
})

/**
 * Zooms at which one more arrow level shows (ROUTE_ARROW_STEP_METERS doubles
 * per level): every 8th arrow below zoom 11, then every 4th, every 2nd, and
 * all of them from zoom 13, about 55 to 110 px apart on screen.
 */
const ROUTE_ARROW_LEVEL_ZOOMS = [11, 12, 13] as const

const routeArrowImageByZoom = (): maplibregl.ExpressionSpecification => {
  const atLevel = (min: number) => [
    "case",
    [">=", ["get", "level"], min],
    ["get", "arrow"],
    "",
  ]
  const top = ROUTE_ARROW_LEVEL_ZOOMS.length
  return [
    "step",
    ["zoom"],
    atLevel(top),
    ...ROUTE_ARROW_LEVEL_ZOOMS.flatMap((zoom, i) => [
      zoom,
      atLevel(top - 1 - i),
    ]),
  ] as unknown as maplibregl.ExpressionSpecification
}

const IS_ROUTE_LINE: maplibregl.ExpressionSpecification = [
  "==",
  ["get", "kind"],
  "line",
]

/**
 * River route lines and their direction arrows sit under the pier markers.
 * Arrows draw below the pier circles and names and never block a name.
 * No-op when the prop is omitted.
 */
const syncRouteLines = (
  map: maplibregl.Map,
  lines: readonly RiverRouteLine[] | undefined,
  dark: boolean
) => {
  if (lines === undefined && !map.getSource(ROUTE_SOURCE_ID)) return
  const data = routeLinesData(lines ?? [], dark)
  for (const feature of data.features) {
    if (feature.properties.kind === "arrow") {
      addRouteArrowImage(
        map,
        feature.properties.color,
        dark,
        "oneWay" in feature.properties && feature.properties.oneWay === true
      )
    }
  }
  if (!map.getSource(ROUTE_SOURCE_ID)) {
    map.addSource(ROUTE_SOURCE_ID, {
      type: "geojson",
      data: data as unknown as GeoJSON.FeatureCollection,
    })
    const before = map.getLayer(LAYER_ID) ? LAYER_ID : undefined
    map.addLayer(
      {
        id: ROUTE_SOLID_LAYER_ID,
        type: "line",
        source: ROUTE_SOURCE_ID,
        filter: ["all", IS_ROUTE_LINE, ["==", ["get", "dash"], "no"]],
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ROUTE_LINE_WIDTH,
          "line-offset": ROUTE_LINE_OFFSET,
        },
      },
      before
    )
    map.addLayer(
      {
        id: ROUTE_DASHED_LAYER_ID,
        type: "line",
        source: ROUTE_SOURCE_ID,
        filter: ["all", IS_ROUTE_LINE, ["==", ["get", "dash"], "yes"]],
        layout: { "line-join": "round", "line-cap": "butt" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ROUTE_LINE_WIDTH,
          "line-offset": ROUTE_LINE_OFFSET,
          "line-dasharray": [2, 1.5],
        },
      },
      before
    )
    map.addLayer(
      {
        id: ROUTE_ARROW_LAYER_ID,
        type: "symbol",
        source: ROUTE_SOURCE_ID,
        filter: ["==", ["get", "kind"], "arrow"],
        layout: {
          // Further out, only higher arrow levels show, so the arrows keep
          // about the same gap on screen at every zoom.
          "icon-image": routeArrowImageByZoom(),
          "icon-rotate": ["get", "rotate"],
          "icon-offset": ROUTE_ARROW_OFFSET,
          "icon-rotation-alignment": "map",
          "icon-keep-upright": false,
          "icon-padding": 2,
          ...ROUTE_ARROW_COLLISION,
        },
      },
      before
    )
    return
  }
  const source = map.getSource(ROUTE_SOURCE_ID) as
    maplibregl.GeoJSONSource | undefined
  source?.setData(data as unknown as GeoJSON.FeatureCollection)
}

/** One point per bus stop dot. */
const busDotsData = (dots: readonly (readonly [number, number])[]) => ({
  type: "FeatureCollection" as const,
  features: dots.map(([lon, lat]) => ({
    type: "Feature" as const,
    properties: {},
    geometry: { type: "Point" as const, coordinates: [lon, lat] },
  })),
})

const paintBusDots = (
  map: maplibregl.Map,
  dots: readonly (readonly [number, number])[]
) => {
  const source = map.getSource(BUS_DOTS_SOURCE_ID) as
    maplibregl.GeoJSONSource | undefined
  source?.setData(busDotsData(dots) as unknown as GeoJSON.FeatureCollection)
}

/** Below this gap, px, two listed pins under the pin zoom would touch: the later one drops to its dot. */
const PIN_TOUCH_PX = BUS_PIN_RADIUS * 2 + 2

/**
 * Below the pin zoom the bus pins give way to the dots. Listed pins
 * (alwaysPinIds) stay pins, but one that would touch another drops to its dot,
 * chosen pins first, so a wide view never piles pins into a blob. A pin that
 * is hidden takes its name with it.
 */
const showBusPins = (
  map: maplibregl.Map,
  markers: Map<string, maplibregl.Marker>,
  pinMinZoom: number | undefined,
  alwaysPinIds?: ReadonlySet<string>,
  selected?: ReadonlySet<string>
) => {
  const low = pinMinZoom !== undefined && map.getZoom() < pinMinZoom
  // Only at wide zoom: closer in, touching pins are nudged apart (spreadBusPins).
  const thin = low && map.getZoom() < BUS_ARROW_MIN_ZOOM
  const kept: { x: number; y: number }[] = []
  const scale = markerScaleAtZoom(map.getZoom())
  const gap = PIN_TOUCH_PX * scale
  const order = [...markers].sort(
    ([a], [b]) =>
      Number(selected?.has(b) === true) - Number(selected?.has(a) === true)
  )
  const hasSource = Boolean(map.getSource(SOURCE_ID))
  for (const [id, marker] of order) {
    let show = !low || alwaysPinIds?.has(id) === true
    if (show && thin && selected?.has(id) !== true) {
      const at = map.project(marker.getLngLat())
      show = !kept.some((other) => Math.hypot(other.x - at.x, other.y - at.y) < gap)
      if (show) kept.push(at)
    } else if (show && thin) {
      kept.push(map.project(marker.getLngLat()))
    }
    marker.getElement().style.display = show ? "" : "none"
    if (hasSource)
      map.setFeatureState({ source: SOURCE_ID, id }, { [THINNED_STATE]: !show })
  }
}

/** Show each pin's chip row only where MapLibre placed its invisible box. */
const placeBusChips = (
  map: maplibregl.Map,
  markers: Map<string, maplibregl.Marker>
) => {
  if (!map.getLayer(BUS_CHIPS_LAYER_ID)) return
  const zoom = map.getZoom()
  const wide = zoom >= BUS_CHIPS_WIDE_MIN_ZOOM
  const layer = wide ? BUS_CHIPS_WIDE_LAYER_ID : BUS_CHIPS_LAYER_ID
  const max = String(wide ? BUS_CHIPS_WIDE_MAX : BUS_CHIPS_MAX)
  const placed = new Set(
    zoom >= BUS_CHIPS_MIN_ZOOM
      ? map
          .queryRenderedFeatures({ layers: [layer] })
          .map((feature) => String(feature.properties?.id ?? ""))
      : []
  )
  // MapLibre places a symbol that hangs over the viewport edge (its
  // symbol-avoid-edges is about tile edges), so a placed row is measured and
  // slid sideways to sit wholly inside the map; one that cannot fit drops.
  const frame = map.getContainer().getBoundingClientRect()
  const inset = 2
  for (const [id, marker] of markers) {
    for (const row of marker
      .getElement()
      .querySelectorAll<HTMLElement>("[data-bus-chips]")) {
      row.style.marginLeft = ""
      if (row.dataset.busChips !== max || !placed.has(id)) {
        delete row.dataset.placed
        continue
      }
      row.dataset.placed = ""
      const box = row.getBoundingClientRect()
      const fits =
        box.width > 0 &&
        box.width <= frame.width - inset * 2 &&
        box.top >= frame.top + inset &&
        box.bottom <= frame.bottom - inset
      if (!fits) {
        delete row.dataset.placed
        continue
      }
      const shift =
        box.left < frame.left + inset
          ? frame.left + inset - box.left
          : box.right > frame.right - inset
            ? frame.right - inset - box.right
            : 0
      if (shift !== 0) row.style.marginLeft = `${shift}px`
    }
  }
}

/**
 * What a bus pin's button draws and reads aloud. While this is unchanged the
 * button is kept, so adding one stop does not rebuild every other pin.
 */
const busPinLook = (
  point: ExplorerPoint,
  marks: PinMarks,
  routeChips: boolean
): string =>
  JSON.stringify([
    point.id,
    point.name,
    point.stopLetter,
    point.towards,
    point.compassBearingDegrees,
    point.lineIds,
    routeChips,
    marks.selected.has(point.id),
    marks.multi,
    pinMarkClass(point.id, marks),
  ])

/** The latest point and pick handler a kept bus pin's click reads. */
type BusPinLive = {
  look: string
  point: ExplorerPoint
  pick: (point: ExplorerPoint, event: MouseEvent) => void
}

const busPinLive = new WeakMap<HTMLElement, BusPinLive>()

/** Pins stack in list order; a kept pin only moves when a new one would otherwise sit out of order. */
const keepBusMarkerOrder = (elements: readonly HTMLElement[]) => {
  const parent = elements[0]?.parentElement
  if (!parent) return
  const outOfOrder = elements.findIndex(
    (element, i) =>
      i > 0 &&
      (elements[i - 1]?.compareDocumentPosition(element) ?? 0) &
        Node.DOCUMENT_POSITION_PRECEDING
  )
  if (outOfOrder < 0) return
  for (const element of elements.slice(outOfOrder - 1)) parent.append(element)
}

const syncBusMarkers = (
  map: maplibregl.Map,
  points: readonly ExplorerPoint[],
  marks: PinMarks,
  onSelect: (point: ExplorerPoint) => void,
  markers: Map<string, maplibregl.Marker>,
  pinMinZoom?: number,
  alwaysPinIds?: ReadonlySet<string>,
  routeChips = false
) => {
  const busPoints = points.filter(
    (point) =>
      isBusPoint(point) &&
      typeof point.lat === "number" &&
      typeof point.lon === "number"
  )
  const nextIds = new Set(busPoints.map((point) => point.id))
  for (const [id, marker] of markers) {
    if (nextIds.has(id)) continue
    removeBusMarker(marker)
    markers.delete(id)
  }
  // A key press has no position (detail 0), so it picks its own pin.
  const pick = (point: ExplorerPoint, event: MouseEvent) => {
    const id =
      marks.multi && event.detail > 0
        ? nearestPinId(
            [...markers].map(([key, pin]) => [key, pin.getElement()] as const),
            event
          )
        : null
    onSelect(busPoints.find((entry) => entry.id === id) ?? point)
  }
  for (const point of busPoints) {
    const selected = marks.selected.has(point.id)
    const existing = markers.get(point.id)
    const live = existing ? busPinLive.get(existing.getElement()) : undefined
    const look = busPinLook(point, marks, routeChips)
    if (existing && live && live.look === look) {
      // Nothing it draws has changed: keep the button, only follow its position and latest handlers.
      live.point = point
      live.pick = pick
      existing.setLngLat([point.lon!, point.lat!])
      setMarkerZIndex(existing.getElement(), selected)
      continue
    }
    if (existing) removeBusMarker(existing)
    const state: BusPinLive = { look, point, pick }
    const marker = new maplibregl.Marker({
      element: createBusStopMarkerElement(
        point,
        marks,
        (_, event) => state.pick(state.point, event),
        routeChips
      ),
      anchor: "center",
    })
      .setLngLat([point.lon!, point.lat!])
      .addTo(map)
    busPinLive.set(marker.getElement(), state)
    setMarkerZIndex(marker.getElement(), selected)
    markers.set(point.id, marker)
  }
  keepBusMarkerOrder(
    busPoints.flatMap((point) => markers.get(point.id)?.getElement() ?? [])
  )
  showBusPins(map, markers, pinMinZoom, alwaysPinIds, marks.selected)
  spreadBusPins(map, markers, points)
  placeBusChips(map, markers)
}

const toCycleDock = (point: ExplorerPoint): CycleHireDock => {
  const bikes = point.bikes ?? 0
  const eBikes = point.eBikes ?? 0
  const spaces = point.spaces ?? 0
  return {
    id: point.id,
    name: point.name,
    bikes,
    eBikes,
    spaces,
    docks: bikes + spaces,
    brokenDocks: 0,
    standardBikes: Math.max(0, bikes - eBikes),
    lat: point.lat,
    lon: point.lon,
  }
}

type ExplorerCyclePinProps = { point: ExplorerPoint; marks: PinMarks }

const ExplorerCyclePinPaint = ({ point, marks }: ExplorerCyclePinProps) => {
  const selected = marks.selected.has(point.id)
  const size = selected ? CYCLE_SELECTED_SIZE : CYCLE_MARKER_SIZE
  const hit = Math.max(size, MIN_TAP_TARGET_PX)
  // The button keeps a 44 px tap target; only the drawn ring scales with zoom.
  return (
    <button
      type="button"
      aria-label={
        marks.multi && selected ? `${point.name}, on the board` : point.name
      }
      className="relative flex cursor-pointer items-center justify-center border-0 bg-transparent p-0"
      style={{ width: hit, height: hit }}
    >
      <span
        className={cn(
          "pointer-events-none block rounded-full in-data-hovered:ring-2 in-data-hovered:ring-foreground",
          pinMarkClass(point.id, marks)
        )}
        style={{
          width: size,
          height: size,
          transform: `scale(var(${MARKER_SCALE_VAR}, 1))`,
          transformOrigin: "center",
        }}
      >
        <CycleHireDockMarker dock={toCycleDock(point)} size={size} />
      </span>
    </button>
  )
}

/** A pin repaints only when its own dock or its own mark changes, not when another pin's does. */
const ExplorerCyclePin = memo(
  ExplorerCyclePinPaint,
  (prev: ExplorerCyclePinProps, next: ExplorerCyclePinProps) =>
    prev.point === next.point &&
    prev.marks.multi === next.marks.multi &&
    prev.marks.selected.has(prev.point.id) ===
      next.marks.selected.has(next.point.id) &&
    pinMarkClass(prev.point.id, prev.marks) ===
      pinMarkClass(next.point.id, next.marks)
)

type CycleMarkerEntry = {
  marker: maplibregl.Marker
  root: Root
  point: ExplorerPoint
  onSelect: (point: ExplorerPoint) => void
}

const disposeCycleMarker = (entry: CycleMarkerEntry) => {
  entry.marker.remove()
  queueMicrotask(() => {
    entry.root.unmount()
  })
}

const paintCycleMarker = (entry: CycleMarkerEntry, marks: PinMarks) => {
  entry.root.render(<ExplorerCyclePin point={entry.point} marks={marks} />)
}

const syncCycleMarkers = (
  map: maplibregl.Map,
  points: readonly ExplorerPoint[],
  marks: PinMarks,
  onSelect: (point: ExplorerPoint) => void,
  markers: Map<string, CycleMarkerEntry>
) => {
  const cyclePoints = points.filter(
    (point) =>
      isCyclePoint(point) &&
      typeof point.lat === "number" &&
      typeof point.lon === "number"
  )
  const nextIds = new Set(cyclePoints.map((point) => point.id))
  for (const [id, entry] of markers) {
    if (nextIds.has(id)) continue
    disposeCycleMarker(entry)
    markers.delete(id)
  }
  for (const point of cyclePoints) {
    const selected = marks.selected.has(point.id)
    const existing = markers.get(point.id)
    if (existing) {
      existing.point = point
      existing.onSelect = onSelect
      existing.marker.setLngLat([point.lon!, point.lat!])
      setMarkerZIndex(existing.marker.getElement(), selected)
      paintCycleMarker(existing, marks)
      continue
    }
    const el = document.createElement("div")
    el.dataset.pointId = point.id
    const root = createRoot(el)
    const marker = new maplibregl.Marker({ element: el, anchor: "center" })
      .setLngLat([point.lon!, point.lat!])
      .addTo(map)
    setMarkerZIndex(el, selected)
    const entry: CycleMarkerEntry = { marker, root, point, onSelect }
    el.addEventListener("click", (event) => {
      event.stopPropagation()
      const current = markers.get(point.id)
      current?.onSelect(current.point)
    })
    paintCycleMarker(entry, marks)
    markers.set(point.id, entry)
  }
}

/**
 * Below the working zoom, docks that would collide give way instead of piling
 * up: the selected dock always shows, then docks in list order (nearest
 * first), each only where it clears the docks already shown and the station
 * circles (thinMarkers). A thinned dock hides its pin and its name.
 */
const thinCycleMarkers = (
  map: maplibregl.Map,
  markers: Map<string, CycleMarkerEntry>,
  points: readonly ExplorerPoint[],
  marks: PinMarks
) => {
  if (markers.size === 0) return
  const scale = markerScaleAtZoom(map.getZoom())
  let visible: Set<string> | null = null
  if (scale < 1) {
    const ranked = []
    const obstacles = []
    for (const point of points) {
      if (typeof point.lat !== "number" || typeof point.lon !== "number")
        continue
      const at = map.project([point.lon, point.lat])
      if (isCyclePoint(point)) {
        if (!markers.has(point.id)) continue
        const selected = marks.selected.has(point.id)
        ranked.push({
          id: point.id,
          x: at.x,
          y: at.y,
          r: ((selected ? CYCLE_SELECTED_SIZE : CYCLE_MARKER_SIZE) / 2) * scale,
          keep: selected,
        })
      } else if (!isBusPoint(point)) {
        obstacles.push({
          x: at.x,
          y: at.y,
          r: STATION_MARK.outerRadius * scale,
        })
      }
    }
    visible = thinMarkers(ranked, obstacles)
  }
  for (const [id, entry] of markers) {
    const show = visible === null || visible.has(id)
    const el = entry.marker.getElement()
    const display = show ? "" : "none"
    const changed = el.style.display !== display
    if (changed) el.style.display = display
    // Re-set while hidden: a theme swap rebuilds the source and drops state.
    if ((changed || !show) && map.getSource(SOURCE_ID))
      map.setFeatureState({ source: SOURCE_ID, id }, { [THINNED_STATE]: !show })
  }
}

/**
 * Explorer-owned MapLibre adapter.
 * Station points use circle + name layers. Bus stops use a red letter disc and
 * a Lucide Mars arrow aimed at the stop bearing. Cycle docks use the occupancy
 * ring marker; the selected dock is larger and its label always paints.
 * always paints. Name labels prefer below, then flip above on collision.
 * Panning does not fetch — Search here asks the parent to query 400m.
 */
const defaultFitPadding = (width: number, height: number) => ({
  top: Math.max(28, Math.min(44, Math.round(height * 0.15))),
  right: Math.max(36, Math.min(72, Math.round(width * 0.2))),
  bottom: Math.max(28, Math.min(44, Math.round(height * 0.15))),
  left: Math.max(36, Math.min(72, Math.round(width * 0.2))),
})

/** A name's offset from its mark, ems, as the label layers place it. */
const labelOffsetEm = (marker: string, selected: boolean) =>
  marker === "cycle"
    ? selected
      ? LABEL_OFFSET_EM.cycleSelected
      : LABEL_OFFSET_EM.cycle
    : marker === "bus"
      ? LABEL_OFFSET_EM.bus
      : LABEL_OFFSET_EM.station

const editorAnchorSignature = new WeakMap<maplibregl.Map, string>()

/**
 * Point labels on a short editor map: each name may take any side of its mark
 * that stays inside the frame (the inward side first), so a name that meets
 * another name moves before it hides and never runs off the canvas. A name is
 * dropped only if its mark itself is off the canvas.
 */
const applyEditorLabelPlacement = (
  collection: ReturnType<typeof toExplorerGeojson>,
  map: maplibregl.Map
) => {
  const width = map.getCanvas().clientWidth
  const height = map.getCanvas().clientHeight
  if (width < 2 || height < 2) return collection
  const choices = new Map<string, { anchors: LabelAnchor[]; em: number }>()
  const placed = {
    ...collection,
    features: collection.features.map((feature) => {
      const coords = feature.geometry.coordinates
      const point = map.project([coords[0]!, coords[1]!])
      const off =
        point.x < 4 ||
        point.x > width - 4 ||
        point.y < 4 ||
        point.y > height - 4
      let anchor: LabelAnchor = "top"
      if (point.x < width * 0.28) anchor = "left"
      else if (point.x > width * 0.72) anchor = "right"
      else if (point.y > height * 0.78) anchor = "bottom"
      else if (point.y < height * 0.22) anchor = "top"
      const { marker, selected, name } = feature.properties
      const px = selected ? STATION_LABEL_SELECTED_PX : STATION_LABEL_PX
      const em = labelOffsetEm(marker, Boolean(selected))
      const anchors = fittingAnchors(
        point,
        { width, height },
        estimateLabelBox(name, px),
        em * px,
        anchor
      )
      const anchorKey = `${em}:${anchors.join(",")}`
      choices.set(anchorKey, { anchors, em })
      return {
        ...feature,
        properties: {
          ...feature.properties,
          name: off ? "" : name,
          anchor,
          anchorKey,
        },
      }
    }),
  }
  const signature = [...choices.keys()].sort().join("|")
  const current = map.getLayer(LABEL_LAYER_ID)
    ? map.getLayoutProperty(LABEL_LAYER_ID, "text-variable-anchor-offset")
    : undefined
  const keyed =
    Array.isArray(current) &&
    JSON.stringify(current[1]) === JSON.stringify(["get", "anchorKey"])
  if (!keyed || editorAnchorSignature.get(map) !== signature) {
    editorAnchorSignature.set(map, signature)
    const cases = [...choices].flatMap(([key, { anchors, em }]) => [
      key,
      ["literal", editorLabelAnchorOffsets(anchors, em)],
    ])
    const expression = (
      cases.length > 0
        ? ["match", ["get", "anchorKey"], ...cases, editorAnchorOffsets()]
        : editorAnchorOffsets()
    ) as maplibregl.ExpressionSpecification
    for (const id of [LABEL_LAYER_ID, SELECTED_LABEL_LAYER_ID]) {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, "text-variable-anchor-offset", expression)
      }
    }
  }
  return placed
}

const basemapStyleOptions = (shortCredit: boolean) =>
  shortCredit
    ? {
        transformStyle: (
          _previous: maplibregl.StyleSpecification | undefined,
          next: maplibregl.StyleSpecification
        ) => withShortBasemapCredit(next),
      }
    : undefined

const collapseMapAttribution = (map: maplibregl.Map) => {
  const el = map.getContainer().querySelector(".maplibregl-ctrl-attrib")
  if (!el) return
  el.classList.remove("maplibregl-compact-show")
  el.removeAttribute("open")
}

const fitMapToBoundsBox = (
  map: maplibregl.Map,
  box: { west: number; east: number; south: number; north: number },
  padding: number | { top: number; right: number; bottom: number; left: number }
) => {
  map.fitBounds(
    [
      [box.west, box.south],
      [box.east, box.north],
    ],
    { padding, maxZoom: 16, animate: false }
  )
}

const fitBoundsSignature = (box: {
  west: number
  east: number
  south: number
  north: number
}) => `bounds:${box.west},${box.east},${box.south},${box.north}`

const fitMapToPoints = (
  map: maplibregl.Map,
  points: readonly ExplorerPoint[],
  padding: number | { top: number; right: number; bottom: number; left: number }
) => {
  const coords = points.filter(
    (point): point is ExplorerPoint & { lat: number; lon: number } =>
      typeof point.lat === "number" && typeof point.lon === "number"
  )
  if (coords.length === 0) return
  const bounds = new maplibregl.LngLatBounds()
  for (const point of coords) bounds.extend([point.lon, point.lat])
  if (
    bounds.getNorth() === bounds.getSouth() ||
    bounds.getEast() === bounds.getWest()
  ) {
    const first = coords[0]!
    bounds.extend([first.lon + 0.001, first.lat + 0.001])
    bounds.extend([first.lon - 0.001, first.lat - 0.001])
  }
  map.fitBounds(bounds, { padding, maxZoom: 16, animate: false })
}

const pointsFitSignature = (points: readonly ExplorerPoint[]) =>
  points
    .filter(
      (point) => typeof point.lat === "number" && typeof point.lon === "number"
    )
    .map((point) => point.id)
    .sort()
    .join(",")

export const ExplorerPointMap = ({
  points,
  selectedId,
  selectedIds,
  emphasisIds,
  hoveredId = null,
  onHoverChange,
  unavailableIds,
  fitOnce = false,
  flyToKey = 0,
  flyToView,
  flyToViewKey = 0,
  centerOn,
  onSelect,
  className,
  onSearchHere,
  searchRadiusMeters = MAP_SEARCH_RADIUS_METERS,
  searchHereLoading = false,
  fitSearchKey = 0,
  searchOrigin = null,
  cooperativeGestures = true,
  busStopLabels = true,
  initialView,
  onViewChange,
  followSelected = true,
  busDots,
  railLines = false,
  pinMinZoom,
  alwaysPinIds,
  fitToPoints = false,
  fitBounds,
  flyToBounds,
  userLocation,
  fitPadding,
  pointLabel,
  pointLabelRank,
  symbolAvoidEdges = false,
  collapseAttribution = false,
  zoomControlsAt = "top-right",
  stationCircleFill,
  routeLines,
  onRouteLineHover,
  onRouteLineSelect,
  busTiers = false,
  searchHereOptIn = false,
}: ExplorerPointMapProps) => {
  const busTiersRef = useRef(busTiers)
  const searchHereOptInRef = useRef(searchHereOptIn)
  // Opt-in pill: hidden on load; ready after the user moves the map.
  const [pill, setPill] = useState<
    "hidden" | "ready" | "loading" | "failed" | "timeout"
  >("hidden")
  const [mapUnavailable, setMapUnavailable] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const stationCircleFillRef = useRef(stationCircleFill)
  const routeLinesRef = useRef(routeLines)
  const routeHoverRef = useRef(onRouteLineHover)
  const routeSelectRef = useRef(onRouteLineSelect)
  const onSelectRef = useRef(onSelect)
  const busStopLabelsRef = useRef(busStopLabels)
  const pinMinZoomRef = useRef(pinMinZoom)
  const alwaysPinRef = useRef(alwaysPinIds)
  const railLinesRef = useRef<RailLines | null>(null)
  const busDotsRef = useRef(busDots)
  const onSearchHereRef = useRef(onSearchHere)
  const onViewChangeRef = useRef(onViewChange)
  const pointsRef = useRef(points)
  const marks = useMemo<PinMarks>(
    () => ({
      selected: selectedIds ?? new Set(selectedId ? [selectedId] : []),
      emphasis: emphasisIds ?? NO_IDS,
      multi: selectedIds !== undefined,
      unavailable: unavailableIds ?? NO_IDS,
    }),
    [selectedId, selectedIds, emphasisIds, unavailableIds]
  )
  const marksRef = useRef(marks)
  const hoverRef = useRef(onHoverChange)
  const pointLabelRef = useRef(pointLabel)
  const symbolAvoidEdgesRef = useRef(symbolAvoidEdges)
  const collapseAttributionRef = useRef(collapseAttribution)
  const shortCreditRef = useRef(false)
  const [mapEpoch, setMapEpoch] = useState(0)
  const lastFitSignatureRef = useRef("")
  const flyToRef = useRef(flyToBounds != null)
  const geojsonRef = useRef<ReturnType<typeof toExplorerGeojson> | null>(null)
  const busMarkersRef = useRef(new Map<string, maplibregl.Marker>())
  const cycleMarkersRef = useRef(new Map<string, CycleMarkerEntry>())
  const programmaticMoveRef = useRef(false)
  const userGestureRef = useRef(false)
  const skipFollowSelectedRef = useRef(false)
  const userMovedSinceFitRef = useRef(false)
  // Set by the person's own pan, zoom or drag: the opening fit then never runs.
  const userTookCameraRef = useRef(false)
  const lastFitKeyRef = useRef(0)
  const showSearchHereRef = useRef(false)
  const searchOriginRef = useRef(searchOrigin)
  const searchRadiusRef = useRef(searchRadiusMeters)
  const dark = useDocumentDark()
  const skipStyleSwapRef = useRef(true)
  const [showSearchHere, setShowSearchHere] = useState(false)
  const [fitKeySeen, setFitKeySeen] = useState(fitSearchKey)
  const [pointsSeen, setPointsSeen] = useState(points)
  if (fitSearchKey !== fitKeySeen) {
    setFitKeySeen(fitSearchKey)
    if (showSearchHere) setShowSearchHere(false)
  }
  if (points !== pointsSeen) {
    setPointsSeen(points)
    if (showSearchHere) setShowSearchHere(false)
  }

  useEffect(() => {
    onSelectRef.current = onSelect
  }, [onSelect])

  useEffect(() => {
    onSearchHereRef.current = onSearchHere
  }, [onSearchHere])

  useEffect(() => {
    onViewChangeRef.current = onViewChange
  }, [onViewChange])

  useEffect(() => {
    pointsRef.current = points
  }, [points])

  useEffect(() => {
    showSearchHereRef.current = showSearchHere
  }, [showSearchHere])

  useEffect(() => {
    marksRef.current = marks
  }, [marks])

  useEffect(() => {
    searchOriginRef.current = searchOrigin
  }, [searchOrigin])

  useEffect(() => {
    searchRadiusRef.current = searchRadiusMeters
  }, [searchRadiusMeters])

  useEffect(() => {
    pointLabelRef.current = pointLabel
  }, [pointLabel])

  useEffect(() => {
    stationCircleFillRef.current = stationCircleFill
  }, [stationCircleFill])

  useEffect(() => {
    routeLinesRef.current = routeLines
  }, [routeLines])
  useEffect(() => {
    routeHoverRef.current = onRouteLineHover
    routeSelectRef.current = onRouteLineSelect
  }, [onRouteLineHover, onRouteLineSelect])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.getSource(SOURCE_ID)) return
    syncRouteLines(map, routeLines, dark)
  }, [routeLines, mapEpoch, dark])

  const geojson = useMemo(
    () =>
      toExplorerGeojson(
        points,
        marks,
        pointLabel,
        pointLabelRank,
        alwaysPinIds,
        busTiers
      ),
    [points, marks, pointLabel, pointLabelRank, alwaysPinIds, busTiers]
  )

  useEffect(() => {
    geojsonRef.current = geojson
  }, [geojson])

  useEffect(() => {
    alwaysPinRef.current = alwaysPinIds
    const map = mapRef.current
    if (map) {
      showBusPins(
        map,
        busMarkersRef.current,
        pinMinZoomRef.current,
        alwaysPinIds,
        marksRef.current.selected
      )
      spreadBusPins(map, busMarkersRef.current, pointsRef.current)
    }
  }, [alwaysPinIds])

  useEffect(() => {
    busDotsRef.current = busDots
    const map = mapRef.current
    if (!map) return
    if (map.getSource(BUS_DOTS_SOURCE_ID)) paintBusDots(map, busDots ?? [])
  }, [busDots])

  useEffect(() => {
    const container = containerRef.current
    if (!container || mapRef.current) return

    // Narrow maps get the short credit so it stays on one line when open.
    shortCreditRef.current = container.clientWidth < SHORT_BASEMAP_CREDIT_BELOW_PX
    let map: maplibregl.Map
    // MapLibre registers a global image callback before it tries WebGL, and only remove()
    // takes it back, so a map that throws while starting would stay in memory. Ask first.
    if (!webglAvailable()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- only the browser can tell, and only once, on mount
      setMapUnavailable(true)
      return
    }
    try {
      map = new maplibregl.Map({
        container,
        style: shortCreditRef.current ? undefined : openFreeMapStyleUrl(dark),
        center: initialView ? [initialView.lon, initialView.lat] : LONDON_CENTER,
        zoom: initialView?.zoom ?? FALLBACK_ZOOM,
        attributionControl: { compact: true },
        cooperativeGestures,
      })
    } catch {
      // No WebGL (a blocked or exhausted GPU): the map's own box says so; the page around it carries on.
      setMapUnavailable(true)
      return
    }
    if (shortCreditRef.current) {
      map.setStyle(openFreeMapStyleUrl(dark), basemapStyleOptions(true))
    }
    provideMissingStyleImages(map)

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      zoomControlsAt
    )
    if (collapseAttributionRef.current) {
      collapseMapAttribution(map)
      map.on("load", () => collapseMapAttribution(map))
    }
    setMapEpoch((epoch) => epoch + 1)

    let pointClickEvent: MouseEvent | null = null
    const handlePointClick = (event: maplibregl.MapMouseEvent) => {
      pointClickEvent = selectPointFromEvent(event, pointsRef.current, onSelectRef.current)
        ? event.originalEvent
        : null
    }

    const handleEnter = () => {
      map.getCanvas().style.cursor = "pointer"
    }
    const handleLeave = () => {
      map.getCanvas().style.cursor = ""
    }

    // DOM pins sit inside the map's canvas container, so their moves come here too.
    let hovered: string | null = null
    const reportHover = (id: string | null) => {
      if (id === hovered) return
      hovered = id
      hoverRef.current?.(id)
    }
    const canHover = window.matchMedia("(hover: hover)").matches
    const handlePointerMove = (event: maplibregl.MapMouseEvent) => {
      if (!hoverRef.current || !canHover) return
      const over = pinIdOf(event.originalEvent.target)
      reportHover(
        over &&
          (nearestPinId(
            [
              ...[...busMarkersRef.current].map(
                ([id, marker]) => [id, marker.getElement()] as const
              ),
              ...[...cycleMarkersRef.current].map(
                ([id, entry]) => [id, entry.marker.getElement()] as const
              ),
            ],
            event.originalEvent
          ) ??
            over)
      )
    }

    const handleMoveStart = (event: maplibregl.MapLibreEvent) => {
      if (!event.originalEvent) return
      userGestureRef.current = true
      userTookCameraRef.current = true
      // The user has taken the camera: a camera call that never moved (already there) no longer counts.
      if (programmaticMoveRef.current) {
        programmaticMoveRef.current = false
        skipFollowSelectedRef.current = false
      }
    }

    const handleMove = () => {
      if (searchHereOptInRef.current) return
      if (!showSearchHereRef.current || !onSearchHereRef.current) return
      const centre = map.getCenter()
      setSearchCircleData(map, centre.lng, centre.lat, searchRadiusRef.current)
    }

    const reportView = (byUser: boolean) => {
      const canvas = map.getCanvas()
      if (canvas.clientWidth < 2 || canvas.clientHeight < 2) return
      onViewChangeRef.current?.(viewOf(map, byUser))
    }

    const handleMoveEnd = () => {
      const byUser = userGestureRef.current && !programmaticMoveRef.current
      if (byUser) userMovedSinceFitRef.current = true
      reportView(byUser)
      // Editor maps: once the view settles, offer each name only the sides
      // that fit the new frame, so a panned name never runs off the edge.
      if (
        symbolAvoidEdgesRef.current &&
        lastFitSignatureRef.current &&
        geojsonRef.current
      ) {
        const source = map.getSource(SOURCE_ID) as
          maplibregl.GeoJSONSource | undefined
        source?.setData(
          applyEditorLabelPlacement(
            geojsonRef.current,
            map
          ) as unknown as GeoJSON.FeatureCollection
        )
      }
      if (programmaticMoveRef.current) {
        programmaticMoveRef.current = false
        skipFollowSelectedRef.current = false
        userGestureRef.current = false
        return
      }
      if (userGestureRef.current && searchHereOptInRef.current)
        setPill((last) => (last === "loading" ? last : "ready"))
      if (
        userGestureRef.current &&
        onSearchHereRef.current &&
        !searchHereOptInRef.current
      ) {
        const origin = resultCircleOrigin(
          searchOriginRef.current,
          pointsRef.current
        )
        const show = viewIsOutsideResultCircle(
          map,
          origin,
          searchRadiusRef.current
        )
        setShowSearchHere(show)
        paintSearchCircle(map, {
          enabled: true,
          previewAtCenter: show,
          searchOrigin: searchOriginRef.current,
          points: pointsRef.current,
          radiusMeters: searchRadiusRef.current,
        })
      }
      userGestureRef.current = false
    }

    const busMarkers = busMarkersRef.current
    const cycleMarkers = cycleMarkersRef.current

    map.on("load", () => {
      applyBasemapFills(map, dark)
      addExplorerLayers(
        map,
        dark,
        busStopLabelsRef.current,
        pinMinZoomRef.current,
        symbolAvoidEdgesRef.current,
        stationCircleFillRef.current,
        busTiersRef.current
      )
      addRailLines(map, railLinesRef.current, dark)
      syncRouteLines(map, routeLinesRef.current, dark)
      const source = map.getSource(SOURCE_ID) as
        maplibregl.GeoJSONSource | undefined
      if (geojsonRef.current) {
        const data =
          symbolAvoidEdgesRef.current && lastFitSignatureRef.current
            ? applyEditorLabelPlacement(geojsonRef.current, map)
            : geojsonRef.current
        source?.setData(data)
      }
      paintBusDots(map, busDotsRef.current ?? [])
      syncBusMarkers(
        map,
        pointsRef.current,
        marksRef.current,
        onSelectRef.current,
        busMarkers,
        pinMinZoomRef.current,
        alwaysPinRef.current,
        busTiersRef.current
      )
      syncCycleMarkers(
        map,
        pointsRef.current,
        marksRef.current,
        onSelectRef.current,
        cycleMarkers
      )
      thinCycleMarkers(
        map,
        cycleMarkers,
        pointsRef.current,
        marksRef.current
      )
      paintSearchCircle(map, {
        enabled: Boolean(onSearchHereRef.current),
        optIn: searchHereOptInRef.current,
        previewAtCenter: false,
        searchOrigin: searchOriginRef.current,
        points: pointsRef.current,
        radiusMeters: searchRadiusRef.current,
      })
      map.on("click", handlePointClick)
      map.on("mousemove", handlePointerMove)
      // Route lines report hover and clicks only when the caller asked (Line status).
      if (routeHoverRef.current || routeSelectRef.current) {
        const routeIdOf = (event: maplibregl.MapLayerMouseEvent) => {
          const id = event.features?.[0]?.properties?.id
          return typeof id === "string" ? id : null
        }
        map.on("mousemove", ROUTE_SOLID_LAYER_ID, (event) => {
          if (!canHover) return
          map.getCanvas().style.cursor = "pointer"
          routeHoverRef.current?.(routeIdOf(event))
        })
        map.on("mouseleave", ROUTE_SOLID_LAYER_ID, () => {
          map.getCanvas().style.cursor = ""
          if (canHover) routeHoverRef.current?.(null)
        })
        map.on("click", ROUTE_SOLID_LAYER_ID, (event) => {
          if (event.originalEvent === pointClickEvent) return
          const id = routeIdOf(event)
          if (id) routeSelectRef.current?.(id)
        })
      }
      map.on("mouseout", () => reportHover(null))
      map.on("mouseenter", HIT_LAYER_ID, handleEnter)
      map.on("mouseenter", LABEL_LAYER_ID, handleEnter)
      map.on("mouseenter", SELECTED_LABEL_LAYER_ID, handleEnter)
      map.on("mouseleave", HIT_LAYER_ID, handleLeave)
      map.on("mouseleave", LABEL_LAYER_ID, handleLeave)
      map.on("mouseleave", SELECTED_LABEL_LAYER_ID, handleLeave)
      map.on("movestart", handleMoveStart)
      // A drag or wheel that takes over a camera move already in flight fires no new movestart.
      map.on("dragstart", handleMoveStart)
      map.on("zoomstart", handleMoveStart)
      map.on("move", handleMove)
      map.on("moveend", handleMoveEnd)
      applyMarkerScale(map, container)
      applyBusTier(map, container)
      if (busTiersRef.current)
        map.on("idle", () => placeBusChips(map, busMarkers))
      map.on("zoomend", () => {
        thinCycleMarkers(
          map,
          cycleMarkers,
          pointsRef.current,
          marksRef.current
        )
      })
      map.on("zoom", () => {
        applyMarkerScale(map, container)
        applyBusTier(map, container)
        showBusPins(
          map,
          busMarkers,
          pinMinZoomRef.current,
          alwaysPinRef.current,
          marksRef.current.selected
        )
        spreadBusPins(map, busMarkers, pointsRef.current)
      })
      reportView(false)
    })

    mapRef.current = map
    // Test seam: a spec that sets window.__tflMapTest receives each live map.
    const testSeam = (
      window as unknown as { __tflMapTest?: { maps: unknown[] } }
    ).__tflMapTest
    testSeam?.maps.push(map)

    if (railLines) {
      void loadRailLines().then((lines) => {
        railLinesRef.current = lines
        if (mapRef.current !== map || !map.getSource(SEARCH_SOURCE_ID)) return
        addRailLines(map, lines, dark)
      })
    }

    return () => {
      for (const marker of busMarkers.values()) {
        removeBusMarker(marker)
      }
      busMarkers.clear()
      for (const entry of cycleMarkers.values()) {
        disposeCycleMarker(entry)
      }
      cycleMarkers.clear()
      if (testSeam) testSeam.maps = testSeam.maps.filter((m) => m !== map)
      map.remove()
      mapRef.current = null
    }
    // Mount once — theme swaps via setStyle below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (skipStyleSwapRef.current) {
      skipStyleSwapRef.current = false
      return
    }

    const applyStyle = () => {
      applyBasemapFills(map, dark)
      addExplorerLayers(
        map,
        dark,
        busStopLabelsRef.current,
        pinMinZoomRef.current,
        symbolAvoidEdgesRef.current,
        stationCircleFillRef.current,
        busTiersRef.current
      )
      addRailLines(map, railLinesRef.current, dark)
      syncRouteLines(map, routeLinesRef.current, dark)
      const source = map.getSource(SOURCE_ID) as
        maplibregl.GeoJSONSource | undefined
      if (geojsonRef.current) {
        const data =
          symbolAvoidEdgesRef.current && lastFitSignatureRef.current
            ? applyEditorLabelPlacement(geojsonRef.current, map)
            : geojsonRef.current
        source?.setData(data)
      }
      paintBusDots(map, busDotsRef.current ?? [])
      syncBusMarkers(
        map,
        pointsRef.current,
        marksRef.current,
        onSelectRef.current,
        busMarkersRef.current,
        pinMinZoomRef.current,
        alwaysPinRef.current,
        busTiersRef.current
      )
      syncCycleMarkers(
        map,
        pointsRef.current,
        marksRef.current,
        onSelectRef.current,
        cycleMarkersRef.current
      )
      thinCycleMarkers(
        map,
        cycleMarkersRef.current,
        pointsRef.current,
        marksRef.current
      )
      paintSearchCircle(map, {
        enabled: Boolean(onSearchHereRef.current),
        optIn: searchHereOptInRef.current,
        previewAtCenter: showSearchHereRef.current,
        searchOrigin: searchOriginRef.current,
        points: pointsRef.current,
        radiusMeters: searchRadiusRef.current,
      })
    }

    map.setStyle(
      openFreeMapStyleUrl(dark),
      basemapStyleOptions(shortCreditRef.current)
    )
    map.once("style.load", applyStyle)
    return () => {
      map.off("style.load", applyStyle)
    }
  }, [dark])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    const updateSource = () => {
      const source = map.getSource(SOURCE_ID) as
        maplibregl.GeoJSONSource | undefined
      const data =
        symbolAvoidEdgesRef.current && lastFitSignatureRef.current
          ? applyEditorLabelPlacement(geojson, map)
          : geojson
      source?.setData(data)
      syncBusMarkers(
        map,
        points,
        marks,
        onSelectRef.current,
        busMarkersRef.current,
        pinMinZoomRef.current,
        alwaysPinRef.current,
        busTiersRef.current
      )
      syncCycleMarkers(
        map,
        points,
        marks,
        onSelectRef.current,
        cycleMarkersRef.current
      )
      thinCycleMarkers(map, cycleMarkersRef.current, points, marks)
    }

    // Our layers are there once the style has loaded; tiles still streaming in after a move must not hold the pins back.
    if (map.getSource(SOURCE_ID)) {
      updateSource()
      return
    }
    // Not "load": that fires only once, and the style also reads unloaded while new tiles stream in.
    map.once("idle", updateSource)
    return () => {
      map.off("idle", updateSource)
    }
  }, [geojson, points, marks])

  useEffect(() => {
    hoverRef.current = onHoverChange
  }, [onHoverChange])

  // After the sync above, so a rebuilt pin keeps its raised look.
  useEffect(() => {
    const raise = (id: string, element: HTMLElement) => {
      const hovered = id === hoveredId
      element.toggleAttribute("data-hovered", hovered)
      setMarkerZIndex(element, hovered || marks.selected.has(id))
    }
    for (const [id, marker] of busMarkersRef.current)
      raise(id, marker.getElement())
    for (const [id, entry] of cycleMarkersRef.current)
      raise(id, entry.marker.getElement())
  }, [hoveredId, geojson, points, marks])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.isStyleLoaded()) return
    paintSearchCircle(map, {
      enabled: Boolean(onSearchHere),
      optIn: searchHereOptIn,
      previewAtCenter: showSearchHere,
      searchOrigin,
      points,
      radiusMeters: searchRadiusMeters,
    })
  }, [
    points,
    searchOrigin,
    searchRadiusMeters,
    onSearchHere,
    showSearchHere,
    searchHereOptIn,
  ])

  useEffect(() => {
    const map = mapRef.current
    if (!map || (!fitToPoints && !fitBounds) || flyToRef.current) return
    const signature = fitBounds
      ? fitBoundsSignature(fitBounds)
      : pointsFitSignature(points)
    if (!signature || signature === lastFitSignatureRef.current) return
    if (fitOnce && lastFitSignatureRef.current) return
    const paddingForMap = () => {
      const box = map.getContainer()
      return fitPadding ?? defaultFitPadding(box.clientWidth, box.clientHeight)
    }
    const apply = () => {
      // The opening fit waits for its points; a pan or zoom made meanwhile wins.
      const opening = !lastFitSignatureRef.current
      lastFitSignatureRef.current = signature
      if (opening && userTookCameraRef.current) return
      skipFollowSelectedRef.current = true
      programmaticMoveRef.current = true
      if (fitBounds) fitMapToBoundsBox(map, fitBounds, paddingForMap())
      else fitMapToPoints(map, points, paddingForMap())
      if (symbolAvoidEdgesRef.current && geojsonRef.current) {
        const source = map.getSource(SOURCE_ID) as
          maplibregl.GeoJSONSource | undefined
        source?.setData(applyEditorLabelPlacement(geojsonRef.current, map))
      }
    }
    if (map.getSource(SOURCE_ID) || map.isStyleLoaded()) {
      apply()
      return
    }
    map.once("idle", apply)
    return () => {
      map.off("idle", apply)
    }
  }, [points, fitToPoints, fitOnce, fitBounds, fitPadding, mapEpoch])

  const userLat = userLocation?.lat
  const userLon = userLocation?.lon
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const container = map.getContainer()
    const clear = () => {
      for (const id of [USER_DOT_COLLISION_ID, USER_LABEL_LAYER_ID, USER_DOT_LAYER_ID, USER_RING_LINE_ID, USER_RING_FILL_ID])
        if (map.getLayer(id)) map.removeLayer(id)
      for (const id of [USER_LABEL_SOURCE_ID, USER_DOT_SOURCE_ID, USER_RING_SOURCE_ID])
        if (map.getSource(id)) map.removeSource(id)
      delete container.dataset.userRing
      delete container.dataset.userDot
    }
    if (userLat == null || userLon == null) {
      if (map.isStyleLoaded()) clear()
      return
    }
    const paint = userLocationPaint(dark)
    const placeLabel = () => {
      const source = map.getSource(USER_LABEL_SOURCE_ID) as
        maplibregl.GeoJSONSource | undefined
      if (!source) return
      const candidates = ringLabelCandidates(userLon, userLat)
      const canvas = map.getCanvas()
      const markers = pointsRef.current.flatMap((point) =>
        typeof point.lat === "number" && typeof point.lon === "number"
          ? [map.project([point.lon, point.lat])]
          : []
      )
      // A generous estimate of the text box, so a near miss counts as a clash.
      const label = {
        width: WALK_RING_LABEL.length * USER_LABEL_PX * 0.62 + 8,
        height: USER_LABEL_PX * 1.6,
      }
      const index = pickRingLabelSpot(
        candidates.map((spot) => map.project(spot)),
        { width: canvas.clientWidth, height: canvas.clientHeight },
        label,
        [...markers, map.project([userLon, userLat])]
      )
      const spot = index >= 0 ? candidates[index] : undefined
      source.setData({
        type: "FeatureCollection",
        features: spot
          ? [
              {
                type: "Feature",
                properties: {},
                geometry: { type: "Point", coordinates: spot },
              },
            ]
          : [],
      })
      container.dataset.userRingLabel = spot ? "shown" : "hidden"
    }
    const apply = () => {
      clear()
      const before = map.getLayer(LAYER_ID) ? LAYER_ID : undefined
      map.addSource(USER_RING_SOURCE_ID, {
        type: "geojson",
        data: walkRingCollection(userLon, userLat),
      })
      map.addLayer(
        {
          id: USER_RING_FILL_ID,
          type: "fill",
          source: USER_RING_SOURCE_ID,
          paint: { "fill-color": paint.ring, "fill-opacity": dark ? 0.05 : 0.035 },
        },
        before
      )
      map.addLayer(
        {
          id: USER_RING_LINE_ID,
          type: "line",
          source: USER_RING_SOURCE_ID,
          paint: {
            "line-color": paint.ring,
            "line-width": 1.5,
            "line-opacity": 0.8,
            "line-dasharray": [2, 1.5],
          },
        },
        before
      )
      map.addSource(USER_DOT_SOURCE_ID, {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [userLon, userLat] },
        },
      })
      map.addLayer({
        id: USER_DOT_LAYER_ID,
        type: "circle",
        source: USER_DOT_SOURCE_ID,
        paint: {
          "circle-radius": USER_DOT_RADIUS_PX,
          "circle-color": paint.dot,
          "circle-stroke-color": paint.dotStroke,
          "circle-stroke-width": USER_DOT_HALO_PX,
        },
      })
      map.addSource(USER_LABEL_SOURCE_ID, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      })
      map.addLayer({
        id: USER_LABEL_LAYER_ID,
        type: "symbol",
        source: USER_LABEL_SOURCE_ID,
        layout: {
          "text-field": WALK_RING_LABEL,
          "text-font": ["Noto Sans Regular"],
          "text-size": USER_LABEL_PX,
          "text-allow-overlap": false,
          "symbol-avoid-edges": true,
        },
        paint: {
          "text-color": paint.label,
          "text-halo-color": paint.labelHalo,
          "text-halo-width": 1.5,
        },
      })
      // Top layer, so it places first: an invisible box over the dot and its
      // halo that stop and dock names must keep clear of, as the station
      // collision box does for station circles.
      if (!map.hasImage(USER_DOT_COLLISION_ID)) {
        map.addImage(USER_DOT_COLLISION_ID, {
          width: USER_DOT_COLLISION_PX,
          height: USER_DOT_COLLISION_PX,
          data: new Uint8Array(USER_DOT_COLLISION_PX * USER_DOT_COLLISION_PX * 4),
        })
      }
      map.addLayer({
        id: USER_DOT_COLLISION_ID,
        type: "symbol",
        source: USER_DOT_SOURCE_ID,
        layout: {
          "icon-image": USER_DOT_COLLISION_ID,
          "icon-padding": 0,
          "icon-allow-overlap": true,
          "icon-ignore-placement": false,
        },
        paint: { "icon-opacity": 0 },
      })
      container.dataset.userRing = "shown"
      // For tests: the dot's drawn colour.
      container.dataset.userDot = paint.dot
      placeLabel()
    }
    let applied = false
    const run = () => {
      applied = true
      apply()
    }
    if (map.isStyleLoaded()) run()
    else map.once("idle", run)
    // Re-place after the camera settles: never during a move.
    const onMoveEnd = () => placeLabel()
    map.on("moveend", onMoveEnd)
    return () => {
      map.off("idle", run)
      map.off("moveend", onMoveEnd)
      if (applied && map.getStyle()) clear()
    }
  }, [userLat, userLon, dark, mapEpoch])

  const flySignature = flyToBounds ? fitBoundsSignature(flyToBounds) : ""
  useEffect(() => {
    flyToRef.current = flySignature !== ""
  }, [flySignature])
  const flyBoxRef = useRef(flyToBounds)
  useEffect(() => {
    flyBoxRef.current = flyToBounds
  })
  // Only the padding changed (a panel above the map grew or shrank): refit only if the user has not
  // moved the camera since the last fit, so a pan is never undone.
  const paddingKey = JSON.stringify(fitPadding ?? null)
  const lastFitAskRef = useRef("")
  useEffect(() => {
    const map = mapRef.current
    const box = flyBoxRef.current
    if (!map || !flySignature || !box) return
    const ask = `${flySignature}|${flyToKey}|${mapEpoch}`
    if (ask === lastFitAskRef.current && userMovedSinceFitRef.current) return
    lastFitAskRef.current = ask
    const apply = () => {
      skipFollowSelectedRef.current = true
      programmaticMoveRef.current = true
      userMovedSinceFitRef.current = false
      const container = map.getContainer()
      map.fitBounds(
        [
          [box.west, box.south],
          [box.east, box.north],
        ],
        {
          padding: fitPadding ??
            defaultFitPadding(container.clientWidth, container.clientHeight),
          maxZoom: 16,
          duration: prefersReducedMotion() ? 0 : 600,
        }
      )
    }
    if (map.getSource(SOURCE_ID) || map.isStyleLoaded()) {
      apply()
      return
    }
    map.once("idle", apply)
    return () => {
      map.off("idle", apply)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the padding is read by value (paddingKey)
  }, [flySignature, flyToKey, paddingKey, mapEpoch])

  // A saved camera, restored as it was (no fit, so no drift from different padding).
  const flyViewRef = useRef(flyToView)
  useEffect(() => {
    flyViewRef.current = flyToView
  })
  const lastViewKeyRef = useRef(flyToViewKey)
  useEffect(() => {
    const map = mapRef.current
    const view = flyViewRef.current
    if (!map || !view || flyToViewKey === lastViewKeyRef.current) return
    lastViewKeyRef.current = flyToViewKey
    skipFollowSelectedRef.current = true
    programmaticMoveRef.current = true
    map.easeTo({
      center: [view.center.lon, view.center.lat],
      zoom: view.zoom,
      bearing: view.bearing,
      pitch: view.pitch,
      duration: prefersReducedMotion() ? 0 : 600,
    })
  }, [flyToViewKey, mapEpoch])

  // Centre on a chosen point, in the part of the map the panels leave open.
  const centerRef = useRef(centerOn)
  const fitPaddingRef = useRef(fitPadding)
  useEffect(() => {
    centerRef.current = centerOn
    fitPaddingRef.current = fitPadding
  })
  const lastCenterKeyRef = useRef(centerOn?.key ?? 0)
  const centerKey = centerOn?.key ?? 0
  useEffect(() => {
    const map = mapRef.current
    const target = centerRef.current
    if (!map || !target || centerKey === lastCenterKeyRef.current) return
    lastCenterKeyRef.current = centerKey
    skipFollowSelectedRef.current = true
    programmaticMoveRef.current = true
    const padding = target.padding ?? fitPaddingRef.current
    map.easeTo({
      center: [target.lon, target.lat],
      ...(padding
        ? {
            padding:
              typeof padding === "number"
                ? { top: padding, right: padding, bottom: padding, left: padding }
                : padding,
          }
        : {}),
      duration: prefersReducedMotion() ? 0 : 400,
    })
  }, [centerKey, mapEpoch])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !fitSearchKey || fitSearchKey === lastFitKeyRef.current) {
      return
    }
    lastFitKeyRef.current = fitSearchKey
    const origin = searchOrigin ?? {
      lat: map.getCenter().lat,
      lon: map.getCenter().lng,
    }
    skipFollowSelectedRef.current = true
    programmaticMoveRef.current = true
    const duration = prefersReducedMotion() ? 0 : 500
    map.fitBounds(circleBounds(origin.lon, origin.lat, searchRadiusMeters), {
      padding: 36,
      maxZoom: SEARCH_FIT_MAX_ZOOM,
      duration,
    })
  }, [fitSearchKey, searchOrigin, searchRadiusMeters])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !selectedId || !followSelected) return
    if (skipFollowSelectedRef.current) return
    const selected = points.find(({ id }) => id === selectedId)
    if (
      !selected ||
      typeof selected.lat !== "number" ||
      typeof selected.lon !== "number"
    ) {
      return
    }

    programmaticMoveRef.current = true
    const duration = prefersReducedMotion() ? 0 : 500
    map.easeTo({
      center: [selected.lon, selected.lat],
      zoom: Math.max(map.getZoom(), SELECTED_ZOOM),
      duration,
    })
  }, [selectedId, points, followSelected])

  const handleSearchHereClick = () => {
    const map = mapRef.current
    if (!map || !onSearchHere) return
    const centre = map.getCenter()
    const run = onSearchHere({ lat: centre.lat, lon: centre.lng })
    if (!searchHereOptIn) return
    setPill("loading")
    let timer = 0
    const timeout = new Promise<"timeout">((resolve) => {
      timer = window.setTimeout(() => resolve("timeout"), SEARCH_HERE_TIMEOUT_MS)
    })
    void Promise.race([Promise.resolve(run), timeout])
      .then(
        (outcome) =>
          outcome === "timeout"
            ? "timeout"
            : outcome === false
              ? "failed"
              : "hidden",
        () => "failed" as const
      )
      .then((next) => {
        window.clearTimeout(timer)
        setPill(next)
      })
  }

  const pillLabel = {
    hidden: "",
    ready: "Search the API here",
    loading: "Searching…",
    failed: "Search failed. Try again",
    timeout: "Search timed out. Try again",
  }[pill]

  return (
    <div
      className={cn(
        "relative h-full min-h-72 w-full overflow-hidden rounded-xl border border-border bg-muted",
        className
      )}
    >
      <div ref={containerRef} hidden={mapUnavailable} className="size-full" />
      {/* Always mounted and empty at first, so a screen reader announces the note when it arrives. */}
      <p
        role="status"
        data-map-unavailable={mapUnavailable ? "" : undefined}
        className={
          mapUnavailable
            ? "absolute inset-0 flex flex-col items-center justify-end gap-2 p-6 text-center text-sm text-balance text-muted-foreground"
            : "sr-only"
        }
      >
        {mapUnavailable ? (
          <>
            <MapPinOff className="size-4 shrink-0" aria-hidden />
            Map unavailable without WebGL. You can still use the controls below.
          </>
        ) : null}
      </p>
      {onSearchHere && searchHereOptIn && pill !== "hidden" ? (
        // Over the map, so it shifts nothing; top centre, clear of the zoom buttons.
        <Button
          type="button"
          size="lg"
          variant="secondary"
          data-search-here-pill={pill}
          disabled={pill === "loading"}
          aria-busy={pill === "loading"}
          aria-live="polite"
          onClick={handleSearchHereClick}
          className="absolute top-3 left-1/2 z-1 -translate-x-1/2 rounded-full shadow-md"
        >
          {pill === "loading" ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : pill === "ready" ? (
            <Search className="size-4" aria-hidden />
          ) : (
            <RotateCw className="size-4" aria-hidden />
          )}
          {pillLabel}
        </Button>
      ) : null}
      {onSearchHere && !searchHereOptIn && showSearchHere ? (
        <Button
          type="button"
          size="lg"
          variant="secondary"
          disabled={searchHereLoading}
          aria-busy={searchHereLoading}
          aria-label="Search this area"
          onClick={handleSearchHereClick}
          className="absolute bottom-10 left-1/2 z-1 -translate-x-1/2 shadow-md"
        >
          {searchHereLoading ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Searching…
            </>
          ) : (
            <>
              <Search className="size-4" aria-hidden />
              Search here
            </>
          )}
        </Button>
      ) : null}
      {mapUnavailable ? null : (
        <p className="sr-only">
          Map of {points.length} points. Selecting a marker or name selects the
          same entity in the list.
        </p>
      )}
    </div>
  )
}
