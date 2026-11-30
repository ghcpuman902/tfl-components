/**
 * Zoom-scaled map markers: full size at and above the working zoom, smaller
 * below it, then held at a floor so a wide view shows many small separate
 * marks instead of a pile. Icons and their labels share the one curve, so a
 * label stays on its mark. The tap target never shrinks (MIN_TAP_TARGET_PX).
 */

export type MarkerZoomCurve = {
  /** Full size at and above this zoom. */
  fullZoom: number
  /** At and below this zoom the marker holds `minScale`. */
  floorZoom: number
  /** Smallest scale, as a share of full size. */
  minScale: number
  /** Scale is rounded to this step, so a slow zoom rewrites it rarely. */
  step: number
}

/**
 * Search and Board maps open at zoom 15, so that view is unchanged. Below it
 * marks shrink linearly and hold at 0.6 from zoom 12.5 down: an 18 px station
 * circle ends at about 11 px and a 12 px name at about 7 px.
 */
export const MARKER_ZOOM_CURVE: MarkerZoomCurve = {
  fullZoom: 15,
  floorZoom: 12.5,
  minScale: 0.6,
  step: 1 / 50,
}

/**
 * Smallest name size, px, at any zoom: the size the live Tube map keeps its
 * names at. Below it names stop being readable on a phone; above it (11 px or
 * more) a zoomed-out view has room for noticeably fewer names.
 */
export const LABEL_MIN_PX = 10

/**
 * Names shrink with their marks but stop at LABEL_MIN_PX, so a 12 px name
 * holds at 10 px (and a 14 px selected name at about 11.7 px).
 */
export const labelZoomCurve = (fullPx: number): MarkerZoomCurve => ({
  ...MARKER_ZOOM_CURVE,
  minScale: Math.min(
    1,
    Math.max(MARKER_ZOOM_CURVE.minScale, LABEL_MIN_PX / fullPx)
  ),
})

/** Smallest tap target on screen, px (Apple HIG 44 pt), at every scale. */
export const MIN_TAP_TARGET_PX = 44

/** CSS custom property that carries the quantised scale to DOM markers. */
export const MARKER_SCALE_VAR = "--map-marker-scale"

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

/** Marker scale at a zoom: 1 at `fullZoom` and above, `minScale` at `floorZoom` and below. */
export const markerScaleAtZoom = (
  zoom: number,
  curve: MarkerZoomCurve = MARKER_ZOOM_CURVE
): number => {
  if (!Number.isFinite(zoom)) return 1
  const { fullZoom, floorZoom, minScale, step } = curve
  const t = clamp((zoom - floorZoom) / (fullZoom - floorZoom), 0, 1)
  const raw = minScale + (1 - minScale) * t
  const stepped = Math.round(raw / step) * step
  return clamp(Number(stepped.toFixed(4)), minScale, 1)
}

/**
 * MapLibre expression for a size that follows the curve. `atFull` may be a
 * number or a data expression (for example a selected / unselected `case`);
 * the engine interpolates between the two stops and clamps beyond them.
 */
export const zoomScaledSize = <T>(
  atFull: number | T,
  curve: MarkerZoomCurve = MARKER_ZOOM_CURVE
): unknown[] => [
  "interpolate",
  ["linear"],
  ["zoom"],
  curve.floorZoom,
  typeof atFull === "number"
    ? atFull * curve.minScale
    : ["*", curve.minScale, atFull],
  curve.fullZoom,
  atFull,
]

/** Radius of an invisible hit circle that keeps the tap target at MIN_TAP_TARGET_PX. */
export const hitRadiusPx = (drawnRadiusPx = 0): number =>
  Math.max(MIN_TAP_TARGET_PX / 2, drawnRadiusPx)

export type ThinnableMarker = {
  id: string
  /** Screen position, px. */
  x: number
  y: number
  /** Drawn radius on screen, px. */
  r: number
  /** Always shown and never blocked (selected, the Board's own, nearest). */
  keep?: boolean
}

export type MarkerObstacle = { x: number; y: number; r: number }

/**
 * Markers that stay visible once a zoomed-out view crowds them. `markers` is
 * in priority order (most wanted first). Kept markers always show; every other
 * marker shows only if it clears the markers already shown and the obstacles
 * (station circles) by `gap` px. A marker never hides one ranked above it.
 */
export const thinMarkers = (
  markers: readonly ThinnableMarker[],
  obstacles: readonly MarkerObstacle[] = [],
  gap = 2
): Set<string> => {
  const shown: ThinnableMarker[] = []
  const visible = new Set<string>()
  const ordered = [
    ...markers.filter((marker) => marker.keep),
    ...markers.filter((marker) => !marker.keep),
  ]
  const clear = (a: MarkerObstacle, b: MarkerObstacle) =>
    Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r + gap
  for (const marker of ordered) {
    if (
      !marker.keep &&
      (shown.some((other) => !clear(marker, other)) ||
        obstacles.some((obstacle) => !clear(marker, obstacle)))
    )
      continue
    shown.push(marker)
    visible.add(marker.id)
  }
  return visible
}

/** Label ranks: lower places first when names collide. */
export const LABEL_RANK_CYCLE = 100
export const LABEL_RANK_BUS = 200

/**
 * Which name wins a collision: stations first, interchanges before
 * single-line stations (each line counts one, each extra mode two), then
 * cycle docks, then bus stops.
 */
export const labelRank = (point: {
  modes?: readonly string[]
  lineIds?: readonly string[]
  marker: "bus" | "cycle" | "station"
}): number => {
  if (point.marker === "bus") return LABEL_RANK_BUS
  if (point.marker === "cycle") return LABEL_RANK_CYCLE
  const lines = new Set(point.lineIds ?? []).size
  const modes = new Set(point.modes ?? []).size
  return Math.max(
    0,
    LABEL_RANK_CYCLE - 1 - (lines + 2 * Math.max(0, modes - 1))
  )
}

/** Metres per screen px at a zoom (512 px tiles) and latitude. */
export const metresPerPixel = (zoom: number, lat: number): number =>
  (40_075_016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom)

/**
 * The zoom at which two neighbouring stops `spacingMeters` apart sit one
 * marker width apart on screen (centre to centre: two marker widths).
 * Further out they would touch, so they merge into a cluster.
 */
export const clusterSplitZoom = (
  spacingMeters: number,
  markerPx: number,
  lat: number
): number =>
  Math.log2(
    (40_075_016.686 * Math.cos((lat * Math.PI) / 180)) /
      (512 * (spacingMeters / (2 * markerPx)))
  )

/**
 * Median distance from a central London bus stop to its nearest neighbour,
 * metres: 41 m across the 990 stops between Kensington and the City
 * (51.49 to 51.53 N, 0.17 to 0.07 W) in the stop index.
 */
export const CENTRAL_BUS_STOP_SPACING_M = 41
/** The bus dot on screen with its halo, px (about 5 px light, 6 px dark). */
export const BUS_DOT_MARKER_PX = 5
/**
 * Bus stops cluster at and below this zoom and split into single dots above
 * it: clusterSplitZoom(41 m, 5 px, 51.51 N) is about 13.5, so the source
 * clusters through z13 and the dots stand alone from z14.
 */
export const BUS_CLUSTER_MAX_ZOOM = Math.floor(
  clusterSplitZoom(CENTRAL_BUS_STOP_SPACING_M, BUS_DOT_MARKER_PX, 51.51)
)
/** Stops within this many px of each other on screen merge into one cluster. */
export const BUS_CLUSTER_RADIUS_PX = 14
