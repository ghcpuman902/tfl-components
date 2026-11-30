"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import maplibregl from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"
import { Loader2, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { useDocumentDark } from "@/hooks/use-document-dark"
import {
  openFreeMapStyleUrl,
  TRANSIT_GEOMETRY_PUBLIC_ASSETS,
} from "@/lib/tfl/geography-credits"
import { mapLineColorForBasemap } from "@/lib/tfl/dark-line-colours"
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
import { routeArrowPaths, type RiverRouteLine } from "@/lib/tfl/river-route-map"

const LONDON_CENTER: [number, number] = [-0.128, 51.508]
const FALLBACK_ZOOM = 12
const SELECTED_ZOOM = MAP_SELECTED_ZOOM
const SEARCH_FIT_MAX_ZOOM = 17
const SOURCE_ID = "explorer-points"
const LAYER_ID = "explorer-points-circle"
const LABEL_LAYER_ID = "explorer-points-label"
const SELECTED_LABEL_LAYER_ID = "explorer-points-label-selected"
const SEARCH_SOURCE_ID = "explorer-search-circle"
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
const CYCLE_MARKER_SIZE = 32
const CYCLE_SELECTED_SIZE = 44
const MARKER_Z_SELECTED = "4"
const MARKER_Z_DEFAULT = "1"
/** Show Search here once this share of the viewport sits outside the result circle. */
const SEARCH_HERE_OUTSIDE_FRACTION = 0.4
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
  onSelect: (point: ExplorerPoint) => void
  className?: string
  /** Omit to hide the Search here control (Tube & rail catalog map). */
  onSearchHere?: (center: { lat: number; lon: number }) => void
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
  /** Label drawn on the map instead of `point.name`. */
  pointLabel?: (point: ExplorerPoint) => string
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
}

export type MapView = {
  center: { lat: number; lon: number }
  bounds: { west: number; south: number; east: number; north: number }
  zoom: number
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
  /** Editor maps only: inward `text-anchor` so a label never leaves the frame. */
  anchor?: string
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
  if (lon == null || lat == null) {
    source.setData(emptyCollection)
    return
  }
  source.setData(searchCircleCollection(lon, lat, radiusMeters))
}

const paintSearchCircle = (
  map: maplibregl.Map,
  options: {
    enabled: boolean
    previewAtCenter: boolean
    searchOrigin: { lat: number; lon: number } | null | undefined
    points: readonly ExplorerPoint[]
    radiusMeters: number
  }
) => {
  if (!options.enabled) {
    setSearchCircleData(map, null, null, options.radiusMeters)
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
const stationCirclePaint = (dark: boolean, fillOverride?: string) => {
  const { fill, stroke } = stationCircleColors(dark)
  return {
    "circle-radius": [
      "case",
      ["boolean", ["get", "selected"], false],
      STATION_MARK_SELECTED.circleRadius,
      STATION_MARK.circleRadius,
    ],
    "circle-color": fillOverride ?? fill,
    "circle-stroke-width": [
      "case",
      ["boolean", ["get", "selected"], false],
      STATION_MARK_SELECTED.ring,
      STATION_MARK.ring,
    ],
    "circle-stroke-color": fillOverride ? "#ffffff" : stroke,
  } as maplibregl.CircleLayerSpecification["paint"]
}

const stationLabelPaint = (dark: boolean) =>
  ({
    "text-color": dark ? "#ffffff" : "#111827",
    "text-halo-color": dark ? "#111827" : "#ffffff",
    "text-halo-width": 1.6,
  }) as maplibregl.SymbolLayerSpecification["paint"]

const labelLayout = (
  selected: boolean,
  avoidEdges = false
): maplibregl.SymbolLayerSpecification["layout"] => ({
  "text-field": ["coalesce", ["get", "name"], ""],
  "text-font": ["Noto Sans Regular"],
  "text-size": selected ? STATION_LABEL_SELECTED_PX : STATION_LABEL_PX,
  // Search: prefer below, then flip above. Editor maps use a per-point inward
  // `text-anchor` so a label never runs off the short frame.
  ...(avoidEdges
    ? {
        "text-anchor": [
          "coalesce",
          ["get", "anchor"],
          "top",
        ] as maplibregl.ExpressionSpecification,
        "symbol-avoid-edges": true,
      }
    : {
        "text-variable-anchor": ["top", "bottom"] as ["top", "bottom"],
      }),
  "text-radial-offset": [
    "case",
    [
      "all",
      ["==", ["get", "marker"], "cycle"],
      ["boolean", ["get", "selected"], false],
    ],
    2.05,
    ["==", ["get", "marker"], "cycle"],
    1.55,
    ["==", ["get", "marker"], "bus"],
    1.5,
    1.15,
  ],
  "text-justify": "auto",
  "text-max-width": 8,
  "text-padding": avoidEdges ? 8 : 2,
  "text-optional": !selected,
  "text-allow-overlap": selected,
  "text-ignore-placement": selected,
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

const addExplorerLayers = (
  map: maplibregl.Map,
  dark: boolean,
  busLabels = true,
  pinMinZoom?: number,
  avoidEdges = false,
  stationFill?: string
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
    map.addLayer({
      id: BUS_DOTS_LAYER_ID,
      type: "circle",
      source: BUS_DOTS_SOURCE_ID,
      maxzoom: pinMinZoom,
      paint: {
        // Fixed px, z11 to z14 (BUS_DOT_R_*); dark is larger and brighter with a thin light halo.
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

  if (!map.getLayer(LAYER_ID)) {
    map.addLayer({
      id: LAYER_ID,
      type: "circle",
      source: SOURCE_ID,
      filter: ["==", ["get", "marker"], "station"],
      paint: stationCirclePaint(dark, stationFill),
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
      layout: labelLayout(false, avoidEdges),
      paint: stationLabelPaint(dark),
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
      layout: labelLayout(true, avoidEdges),
      paint: {
        ...stationLabelPaint(dark),
        "text-halo-width": 2,
      },
    })
  }
}

const selectPointFromEvent = (
  event: maplibregl.MapLayerMouseEvent,
  points: readonly ExplorerPoint[],
  onSelect: (point: ExplorerPoint) => void
) => {
  const id = event.features?.[0]?.properties?.id as string | undefined
  if (!id) return
  const point = points.find((entry) => entry.id === id)
  if (point) onSelect(point)
}

const toExplorerGeojson = (
  points: readonly ExplorerPoint[],
  selectedId?: string | null,
  pointLabel?: (point: ExplorerPoint) => string
) => ({
  type: "FeatureCollection" as const,
  features: points
    .filter(
      (point) => typeof point.lat === "number" && typeof point.lon === "number"
    )
    .map((point) => {
      const bus = isBusPoint(point)
      const cycle = isCyclePoint(point)
      const properties: PointFeatureProperties = {
        id: point.id,
        name: pointLabel ? pointLabel(point) : point.name,
        selected: point.id === selectedId,
        marker: bus ? "bus" : cycle ? "cycle" : "station",
        stopLetter: bus ? (point.stopLetter ?? "") : "",
      }
      if (bus && point.compassBearingDegrees !== undefined) {
        properties.bearing = point.compassBearingDegrees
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
  for (const [id, marker] of markers) {
    if (marker.getElement().style.display === "none") {
      marker.setOffset([0, 0])
      continue
    }
    const at = map.project(marker.getLngLat())
    discs.push({ id, x: at.x, y: at.y, r: BUS_PIN_RADIUS })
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
      r: STATION_MARK.outerRadius,
    })
    if (point.name)
      obstacles.push(stationLabelBox(at.x, at.y, point.name, STATION_LABEL_PX))
  }
  const offsets = spreadDiscs(discs, obstacles)
  for (const [id, { dx, dy }] of offsets) markers.get(id)?.setOffset([dx, dy])
}

const createBusStopMarkerElement = (
  point: ExplorerPoint,
  selected: boolean,
  onSelect: (point: ExplorerPoint) => void
): HTMLButtonElement => {
  const button = document.createElement("button")
  button.type = "button"
  button.className =
    "relative flex size-9 cursor-pointer items-center justify-center overflow-visible border-0 bg-transparent p-0"
  const letter = point.stopLetter ?? ""
  button.setAttribute(
    "aria-label",
    [
      point.name,
      letter ? `stop ${letter}` : null,
      point.towards ? `towards ${point.towards}` : null,
    ]
      .filter(Boolean)
      .join(", ")
  )

  if (point.compassBearingDegrees !== undefined) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
    svg.setAttribute("viewBox", "0 0 24 24")
    svg.setAttribute("aria-hidden", "true")
    svg.setAttribute(
      "class",
      "pointer-events-none absolute inset-0 overflow-visible"
    )
    svg.style.transform = `rotate(${point.compassBearingDegrees}deg)`
    svg.innerHTML = `
      <g transform="translate(12,12) rotate(-45) scale(1.45) translate(-10,-14)" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <g stroke="#ffffff" stroke-width="3.25">${LUCIDE_MARS_ARROW_PATHS}</g>
        <g stroke="${BUS_RED}" stroke-width="2">${LUCIDE_MARS_ARROW_PATHS}</g>
      </g>
    `
    button.append(svg)
  }

  // The registry StopLetterBadge (always a true circle), not a DOM copy of it.
  const pin = document.createElement("span")
  pin.className = "relative z-1 inline-flex"
  button.append(pin)
  const root = createRoot(pin)
  root.render(
    <StopLetterBadge
      letter={letter}
      size="sm"
      className={cn(
        "shadow-[0_0_0_1.5px_white]",
        selected && "ring-2 ring-foreground"
      )}
    />
  )
  busPinRoots.set(button, root)

  button.addEventListener("click", (event) => {
    event.stopPropagation()
    onSelect(point)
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

const routeArrowImageId = (color: string, dark: boolean) =>
  `river-route-arrow-${dark ? "dark" : "light"}-${color}`

const ROUTE_ARROW_PX = 10
const ROUTE_ARROW_RATIO = 2

/** A small chevron pointing along +x (the line's direction), in `color` with a halo. */
const addRouteArrowImage = (
  map: maplibregl.Map,
  color: string,
  dark: boolean
) => {
  const id = routeArrowImageId(color, dark)
  if (map.hasImage(id) || typeof document === "undefined") return
  const size = ROUTE_ARROW_PX * ROUTE_ARROW_RATIO
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  ctx.scale(ROUTE_ARROW_RATIO, ROUTE_ARROW_RATIO)
  ctx.lineCap = "round"
  ctx.lineJoin = "round"
  const chevron = () => {
    ctx.beginPath()
    ctx.moveTo(3.5, 2)
    ctx.lineTo(7, 5)
    ctx.lineTo(3.5, 8)
    ctx.stroke()
  }
  ctx.strokeStyle = routeArrowHalo(dark)
  ctx.lineWidth = 4
  chevron()
  ctx.strokeStyle = color
  ctx.lineWidth = 1.75
  chevron()
  map.addImage(id, ctx.getImageData(0, 0, size, size), {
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
      },
      geometry: {
        type: "LineString" as const,
        coordinates: line.coordinates.map((point) => [point[0], point[1]]),
      },
    }
    if (line.arrows === false) return [route]
    const arrows = routeArrowPaths(line.coordinates).map((half) => ({
      type: "Feature" as const,
      properties: {
        id: line.id,
        kind: "arrow",
        color,
        arrow: routeArrowImageId(color, dark),
        dash: "no",
      },
      geometry: {
        type: "LineString" as const,
        coordinates: half.map((point) => [point[0], point[1]]),
      },
    }))
    return [route, ...arrows]
  }),
})

const IS_ROUTE_LINE: maplibregl.ExpressionSpecification = [
  "==",
  ["get", "kind"],
  "line",
]

/**
 * River route lines and their direction arrows sit under the pier markers.
 * Arrows are symbols below the pier labels, so labels win any collision.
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
      addRouteArrowImage(map, feature.properties.color, dark)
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
          "line-width": ["interpolate", ["linear"], ["zoom"], 11, 2, 14, 3.5],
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
          "line-width": ["interpolate", ["linear"], ["zoom"], 11, 2, 14, 3.5],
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
          "symbol-placement": "line",
          "symbol-spacing": 120,
          "icon-image": ["get", "arrow"],
          "icon-rotation-alignment": "map",
          "icon-keep-upright": false,
          "icon-padding": 2,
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

const busDotsData = (dots: readonly (readonly [number, number])[]) => ({
  type: "FeatureCollection" as const,
  features:
    dots.length === 0
      ? []
      : [
          {
            type: "Feature" as const,
            properties: {},
            geometry: {
              type: "MultiPoint" as const,
              coordinates: dots.map(([lon, lat]) => [lon, lat]),
            },
          },
        ],
})

const paintBusDots = (
  map: maplibregl.Map,
  dots: readonly (readonly [number, number])[]
) => {
  const source = map.getSource(BUS_DOTS_SOURCE_ID) as
    maplibregl.GeoJSONSource | undefined
  source?.setData(busDotsData(dots) as unknown as GeoJSON.FeatureCollection)
}

/** Below the pin zoom the bus pins give way to the dots. */
const showBusPins = (
  map: maplibregl.Map,
  markers: Map<string, maplibregl.Marker>,
  pinMinZoom: number | undefined,
  alwaysPinIds?: ReadonlySet<string>
) => {
  const low = pinMinZoom !== undefined && map.getZoom() < pinMinZoom
  for (const [id, marker] of markers) {
    marker.getElement().style.display =
      low && !alwaysPinIds?.has(id) ? "none" : ""
  }
}

const syncBusMarkers = (
  map: maplibregl.Map,
  points: readonly ExplorerPoint[],
  selectedId: string | null | undefined,
  onSelect: (point: ExplorerPoint) => void,
  markers: Map<string, maplibregl.Marker>,
  pinMinZoom?: number,
  alwaysPinIds?: ReadonlySet<string>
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
  for (const point of busPoints) {
    const existing = markers.get(point.id)
    if (existing) removeBusMarker(existing)
    const marker = new maplibregl.Marker({
      element: createBusStopMarkerElement(
        point,
        point.id === selectedId,
        onSelect
      ),
      anchor: "center",
    })
      .setLngLat([point.lon!, point.lat!])
      .addTo(map)
    setMarkerZIndex(marker.getElement(), point.id === selectedId)
    markers.set(point.id, marker)
  }
  showBusPins(map, markers, pinMinZoom, alwaysPinIds)
  spreadBusPins(map, markers, points)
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

const ExplorerCyclePin = ({
  point,
  selected,
}: {
  point: ExplorerPoint
  selected: boolean
}) => {
  const size = selected ? CYCLE_SELECTED_SIZE : CYCLE_MARKER_SIZE
  return (
    <button
      type="button"
      aria-label={point.name}
      className="relative block cursor-pointer border-0 bg-transparent p-0"
      style={{ width: size, height: size }}
    >
      <CycleHireDockMarker dock={toCycleDock(point)} size={size} />
    </button>
  )
}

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

const paintCycleMarker = (entry: CycleMarkerEntry, selected: boolean) => {
  entry.root.render(
    <ExplorerCyclePin point={entry.point} selected={selected} />
  )
}

const syncCycleMarkers = (
  map: maplibregl.Map,
  points: readonly ExplorerPoint[],
  selectedId: string | null | undefined,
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
    const selected = point.id === selectedId
    const existing = markers.get(point.id)
    if (existing) {
      existing.point = point
      existing.onSelect = onSelect
      existing.marker.setLngLat([point.lon!, point.lat!])
      setMarkerZIndex(existing.marker.getElement(), selected)
      paintCycleMarker(existing, selected)
      continue
    }
    const el = document.createElement("div")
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
    paintCycleMarker(entry, selected)
    markers.set(point.id, entry)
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

/**
 * Point labels on a short editor map: place each name towards the centre so
 * it cannot run off the canvas, and drop it only if the mark itself is off.
 */
const applyEditorLabelPlacement = (
  collection: ReturnType<typeof toExplorerGeojson>,
  map: maplibregl.Map
) => {
  const width = map.getCanvas().clientWidth
  const height = map.getCanvas().clientHeight
  if (width < 2 || height < 2) return collection
  return {
    ...collection,
    features: collection.features.map((feature) => {
      const coords = feature.geometry.coordinates
      const point = map.project([coords[0]!, coords[1]!])
      const off =
        point.x < 4 ||
        point.x > width - 4 ||
        point.y < 4 ||
        point.y > height - 4
      let anchor = "top"
      if (point.x < width * 0.28) anchor = "left"
      else if (point.x > width * 0.72) anchor = "right"
      else if (point.y > height * 0.78) anchor = "bottom"
      else if (point.y < height * 0.22) anchor = "top"
      return {
        ...feature,
        properties: {
          ...feature.properties,
          name: off ? "" : feature.properties.name,
          anchor,
        },
      }
    }),
  }
}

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
  fitPadding,
  pointLabel,
  symbolAvoidEdges = false,
  collapseAttribution = false,
  stationCircleFill,
  routeLines,
}: ExplorerPointMapProps) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const stationCircleFillRef = useRef(stationCircleFill)
  const routeLinesRef = useRef(routeLines)
  const onSelectRef = useRef(onSelect)
  const busStopLabelsRef = useRef(busStopLabels)
  const pinMinZoomRef = useRef(pinMinZoom)
  const alwaysPinRef = useRef(alwaysPinIds)
  const railLinesRef = useRef<RailLines | null>(null)
  const busDotsRef = useRef(busDots)
  const onSearchHereRef = useRef(onSearchHere)
  const onViewChangeRef = useRef(onViewChange)
  const pointsRef = useRef(points)
  const selectedIdRef = useRef(selectedId)
  const pointLabelRef = useRef(pointLabel)
  const symbolAvoidEdgesRef = useRef(symbolAvoidEdges)
  const collapseAttributionRef = useRef(collapseAttribution)
  const [mapEpoch, setMapEpoch] = useState(0)
  const lastFitSignatureRef = useRef("")
  const geojsonRef = useRef<ReturnType<typeof toExplorerGeojson> | null>(null)
  const busMarkersRef = useRef(new Map<string, maplibregl.Marker>())
  const cycleMarkersRef = useRef(new Map<string, CycleMarkerEntry>())
  const programmaticMoveRef = useRef(false)
  const userGestureRef = useRef(false)
  const skipFollowSelectedRef = useRef(false)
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
    selectedIdRef.current = selectedId
  }, [selectedId])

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
    const map = mapRef.current
    if (!map || !map.getSource(SOURCE_ID)) return
    syncRouteLines(map, routeLines, dark)
  }, [routeLines, mapEpoch, dark])

  const geojson = useMemo(
    () => toExplorerGeojson(points, selectedId, pointLabel),
    [points, selectedId, pointLabel]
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
        alwaysPinIds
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

    const map = new maplibregl.Map({
      container,
      style: openFreeMapStyleUrl(dark),
      center: initialView ? [initialView.lon, initialView.lat] : LONDON_CENTER,
      zoom: initialView?.zoom ?? FALLBACK_ZOOM,
      attributionControl: { compact: true },
      cooperativeGestures,
    })
    provideMissingStyleImages(map)

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "top-right"
    )
    if (collapseAttributionRef.current) {
      collapseMapAttribution(map)
      map.on("load", () => collapseMapAttribution(map))
    }
    setMapEpoch((epoch) => epoch + 1)

    const handlePointClick = (event: maplibregl.MapLayerMouseEvent) => {
      selectPointFromEvent(event, pointsRef.current, onSelectRef.current)
    }

    const handleEnter = () => {
      map.getCanvas().style.cursor = "pointer"
    }
    const handleLeave = () => {
      map.getCanvas().style.cursor = ""
    }

    const handleMoveStart = (event: maplibregl.MapLibreEvent) => {
      if (event.originalEvent) userGestureRef.current = true
    }

    const handleMove = () => {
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
      reportView(userGestureRef.current && !programmaticMoveRef.current)
      if (programmaticMoveRef.current) {
        programmaticMoveRef.current = false
        skipFollowSelectedRef.current = false
        userGestureRef.current = false
        return
      }
      if (userGestureRef.current && onSearchHereRef.current) {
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
      addExplorerLayers(
        map,
        dark,
        busStopLabelsRef.current,
        pinMinZoomRef.current,
        symbolAvoidEdgesRef.current,
        stationCircleFillRef.current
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
        selectedIdRef.current,
        onSelectRef.current,
        busMarkers,
        pinMinZoomRef.current,
        alwaysPinRef.current
      )
      syncCycleMarkers(
        map,
        pointsRef.current,
        selectedIdRef.current,
        onSelectRef.current,
        cycleMarkers
      )
      paintSearchCircle(map, {
        enabled: Boolean(onSearchHereRef.current),
        previewAtCenter: false,
        searchOrigin: searchOriginRef.current,
        points: pointsRef.current,
        radiusMeters: searchRadiusRef.current,
      })
      map.on("click", LAYER_ID, handlePointClick)
      map.on("click", LABEL_LAYER_ID, handlePointClick)
      map.on("click", SELECTED_LABEL_LAYER_ID, handlePointClick)
      map.on("mouseenter", LAYER_ID, handleEnter)
      map.on("mouseenter", LABEL_LAYER_ID, handleEnter)
      map.on("mouseenter", SELECTED_LABEL_LAYER_ID, handleEnter)
      map.on("mouseleave", LAYER_ID, handleLeave)
      map.on("mouseleave", LABEL_LAYER_ID, handleLeave)
      map.on("mouseleave", SELECTED_LABEL_LAYER_ID, handleLeave)
      map.on("movestart", handleMoveStart)
      map.on("move", handleMove)
      map.on("moveend", handleMoveEnd)
      map.on("zoom", () => {
        showBusPins(
          map,
          busMarkers,
          pinMinZoomRef.current,
          alwaysPinRef.current
        )
        spreadBusPins(map, busMarkers, pointsRef.current)
      })
      reportView(false)
    })

    mapRef.current = map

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
      addExplorerLayers(
        map,
        dark,
        busStopLabelsRef.current,
        pinMinZoomRef.current,
        symbolAvoidEdgesRef.current,
        stationCircleFillRef.current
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
        selectedIdRef.current,
        onSelectRef.current,
        busMarkersRef.current,
        pinMinZoomRef.current,
        alwaysPinRef.current
      )
      syncCycleMarkers(
        map,
        pointsRef.current,
        selectedIdRef.current,
        onSelectRef.current,
        cycleMarkersRef.current
      )
      paintSearchCircle(map, {
        enabled: Boolean(onSearchHereRef.current),
        previewAtCenter: showSearchHereRef.current,
        searchOrigin: searchOriginRef.current,
        points: pointsRef.current,
        radiusMeters: searchRadiusRef.current,
      })
    }

    map.setStyle(openFreeMapStyleUrl(dark))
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
        selectedId,
        onSelectRef.current,
        busMarkersRef.current,
        pinMinZoomRef.current,
        alwaysPinRef.current
      )
      syncCycleMarkers(
        map,
        points,
        selectedId,
        onSelectRef.current,
        cycleMarkersRef.current
      )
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
  }, [geojson, points, selectedId])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.isStyleLoaded()) return
    paintSearchCircle(map, {
      enabled: Boolean(onSearchHere),
      previewAtCenter: showSearchHere,
      searchOrigin,
      points,
      radiusMeters: searchRadiusMeters,
    })
  }, [points, searchOrigin, searchRadiusMeters, onSearchHere, showSearchHere])

  useEffect(() => {
    const map = mapRef.current
    if (!map || (!fitToPoints && !fitBounds)) return
    const signature = fitBounds
      ? fitBoundsSignature(fitBounds)
      : pointsFitSignature(points)
    if (!signature || signature === lastFitSignatureRef.current) return
    const paddingForMap = () => {
      const box = map.getContainer()
      return fitPadding ?? defaultFitPadding(box.clientWidth, box.clientHeight)
    }
    const apply = () => {
      lastFitSignatureRef.current = signature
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
  }, [points, fitToPoints, fitBounds, fitPadding, mapEpoch])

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
    const selected = points.find((point) => point.id === selectedId)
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
    onSearchHere({ lat: centre.lat, lon: centre.lng })
  }

  return (
    <div
      className={cn(
        "relative h-full min-h-72 w-full overflow-hidden rounded-xl border border-border bg-muted",
        className
      )}
    >
      <div ref={containerRef} className="size-full" />
      {onSearchHere && showSearchHere ? (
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
      <p className="sr-only">
        Map of {points.length} points. Selecting a marker or name selects the
        same entity in the list.
      </p>
    </div>
  )
}
