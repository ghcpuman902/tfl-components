/**
 * Default views and selection helpers for the Board Customise editors.
 * Cycle hire opens around the Board stop; River boats open on the central
 * Thames. Geometry of markers stays in the shared map components.
 */

import { EXPLORER_LOCATE_RADIUS_METERS } from "@/lib/tfl/explorer-point-search"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"
import { distanceMeters } from "@/lib/tfl/geo"
import { getLineColourToken } from "@/lib/tfl/line-colour-map"

/** Board-stop centred view for Cycle hire, Trains and Buses. */
export const BOARD_STOP_MAP_ZOOM = 15

/**
 * Central Thames, Westminster to Greenwich. Its centre is the River list's
 * and Cycle hire's fallback origin when the Board has no stop.
 */
export const CENTRAL_THAMES_BOUNDS = {
  west: -0.132,
  east: 0.002,
  south: 51.478,
  north: 51.512,
} as const

/** London River Services hex from the brand / line-colour registry. Same in light and dark. */
export const RIVER_SERVICES_HEX = getLineColourToken("river")!.hex

export const CENTRAL_THAMES_VIEW = {
  lat: (CENTRAL_THAMES_BOUNDS.south + CENTRAL_THAMES_BOUNDS.north) / 2,
  lon: (CENTRAL_THAMES_BOUNDS.west + CENTRAL_THAMES_BOUNDS.east) / 2,
  zoom: 11.5,
} as const

/**
 * River editor opening frame: the central river path, Westminster through
 * Canary Wharf to Greenwich, centred on the Thames. With the slim side
 * padding below it opens at about zoom 10.8 at 390. Outer piers stay on the
 * map; pan or zoom out to reach them.
 */
export const RIVER_EDITOR_OPEN_BOUNDS = {
  west: -0.127,
  east: -0.006,
  south: 51.4815,
  north: 51.5095,
} as const

/** Slim side padding so the whole central river fits the phone-width map. */
export const RIVER_EDITOR_OPEN_PADDING = {
  top: 36,
  right: 20,
  bottom: 36,
  left: 20,
} as const

export const RIVER_EDITOR_OPEN_VIEW = {
  lat: (RIVER_EDITOR_OPEN_BOUNDS.south + RIVER_EDITOR_OPEN_BOUNDS.north) / 2,
  lon: (RIVER_EDITOR_OPEN_BOUNDS.west + RIVER_EDITOR_OPEN_BOUNDS.east) / 2,
  zoom: 10.8,
} as const

/**
 * Padding (px) so editor-map fitBounds keeps markers in frame at 390, 320
 * and 240 without collapsing the inner view. Labels that would still meet
 * the edge are hidden after the camera settles, not clipped.
 */
export const editorMapFitPadding = (width: number, height: number) => ({
  top: Math.max(28, Math.min(44, Math.round(height * 0.15))),
  right: Math.max(36, Math.min(72, Math.round(width * 0.2))),
  bottom: Math.max(28, Math.min(44, Math.round(height * 0.15))),
  left: Math.max(36, Math.min(72, Math.round(width * 0.2))),
})

/** Geographic box of the points that have coordinates, or null if none. */
export const lngLatBoundsOfPoints = (
  points: readonly { lat?: number; lon?: number }[]
): { west: number; east: number; south: number; north: number } | null => {
  const coords = points.filter(
    (point): point is { lat: number; lon: number } =>
      typeof point.lat === "number" && typeof point.lon === "number"
  )
  if (coords.length === 0) return null
  let west = coords[0].lon
  let east = coords[0].lon
  let south = coords[0].lat
  let north = coords[0].lat
  for (const point of coords.slice(1)) {
    west = Math.min(west, point.lon)
    east = Math.max(east, point.lon)
    south = Math.min(south, point.lat)
    north = Math.max(north, point.lat)
  }
  if (west === east || south === north) {
    const pad = 0.001
    return {
      west: west - pad,
      east: east + pad,
      south: south - pad,
      north: north + pad,
    }
  }
  return { west, east, south, north }
}

/** Map label for a river pier: drop the trailing "Pier" so the name is shorter. */
export const pierMapLabel = (name: string): string => {
  const shortened = name.replace(/\s+Pier$/i, "").trim()
  return shortened || name
}

/**
 * Points nearest to `origin` first, then by name. Used by the River editor
 * list: Board stop when the Board has one, otherwise the default view centre.
 */
export const pointsByDistance = <
  T extends { name: string; lat?: number; lon?: number },
>(
  points: readonly T[],
  origin: { lat: number; lon: number }
): T[] => {
  const ranked: { point: T; distance: number }[] = []
  const rest: T[] = []
  for (const point of points) {
    if (typeof point.lat !== "number" || typeof point.lon !== "number") {
      rest.push(point)
      continue
    }
    ranked.push({
      point,
      distance: distanceMeters(origin.lat, origin.lon, point.lat, point.lon),
    })
  }
  ranked.sort((a, b) => {
    if (a.distance !== b.distance) return a.distance - b.distance
    return a.point.name.localeCompare(b.point.name, "en-GB", {
      sensitivity: "base",
    })
  })
  return [...ranked.map((row) => row.point), ...rest]
}

export const pointInBounds = (
  point: { lat: number; lon: number },
  bounds: {
    west: number
    east: number
    south: number
    north: number
  } = CENTRAL_THAMES_BOUNDS
) =>
  point.lat >= bounds.south &&
  point.lat <= bounds.north &&
  point.lon >= bounds.west &&
  point.lon <= bounds.east

export const boardStopView = (
  near: { lat: number; lon: number } | undefined
) =>
  near
    ? { lat: near.lat, lon: near.lon, zoom: BOARD_STOP_MAP_ZOOM }
    : {
        lat: CENTRAL_THAMES_VIEW.lat,
        lon: CENTRAL_THAMES_VIEW.lon,
        zoom: BOARD_STOP_MAP_ZOOM,
      }

/** Same sentence as today, as a single line (no line break). */
export const nothingNearLine = (stationName: string) =>
  `Nothing near ${stationName}, so this part stays off the board.`

/** Chosen points with a position that the map's current view does not show. */
export const pointsOutsideView = <
  T extends { id: string; lat?: number; lon?: number },
>(
  points: readonly T[],
  chosen: ReadonlySet<string>,
  view: { west: number; east: number; south: number; north: number }
): T[] =>
  points.filter(
    (point) =>
      chosen.has(point.id) &&
      typeof point.lat === "number" &&
      typeof point.lon === "number" &&
      !pointInBounds({ lat: point.lat, lon: point.lon }, view)
  )

/**
 * Stops whose live times failed to load or came back empty. Nothing is known
 * while the first read is under way, so no stop is marked then.
 */
export const stopsWithoutLiveTimes = (
  ids: readonly string[],
  read: {
    data: readonly { naptanId?: string }[]
    fetchError: string | null
    fetchedAt: number | null
  }
): ReadonlySet<string> => {
  if (read.fetchError) return new Set(ids)
  if (read.fetchedAt === null) return new Set()
  const live = new Set(read.data.map((row) => row.naptanId?.trim()))
  return new Set(ids.filter((id) => !live.has(id)))
}

/** Append a dock id, keeping order and dropping duplicates. */
export const selectCycleDock = (
  ids: readonly string[],
  dockId: string
): readonly string[] => {
  const id = dockId.trim()
  if (!id || ids.includes(id)) return ids
  return [...ids, id]
}

export const selectRiverPier = (pierId: string): string | null => {
  const id = pierId.trim()
  return id || null
}

/** Map markers for a river pier; same modes the explorer map already uses. */
export const riverPierToExplorerPoint = (pier: {
  id: string
  name: string
  lat?: number
  lon?: number
  lines: readonly string[]
}) => ({
  id: pier.id,
  name: pier.name,
  lat: pier.lat,
  lon: pier.lon,
  kind: "stopPoint" as const,
  modes: ["river-bus"],
  lineIds: [...pier.lines],
})

/** Station circle, as the search map draws a rail station. */
export const stationToExplorerPoint = (station: {
  id: string
  name: string
  lat?: number
  lon?: number
  modes?: readonly string[]
  lines?: readonly string[]
  aliasIds?: readonly string[]
}): ExplorerPoint => ({
  id: station.id,
  name: station.name,
  kind: "stopPoint",
  lat: station.lat,
  lon: station.lon,
  modes: [...(station.modes ?? [])].filter((mode) => mode !== "bus"),
  lineIds: station.lines ? [...station.lines] : undefined,
  aliasIds: station.aliasIds ? [...station.aliasIds] : undefined,
})

/** Bus-stop pin, as the search map draws a stop (letter badge). */
export const busStopToExplorerPoint = (stop: {
  id: string
  name: string
  lat?: number
  lon?: number
  stopLetter?: string
  towards?: string
}): ExplorerPoint => ({
  id: stop.id,
  name: stop.name,
  kind: "stopPoint",
  lat: stop.lat,
  lon: stop.lon,
  modes: ["bus"],
  stopLetter: stop.stopLetter,
  towards: stop.towards,
})

/**
 * Trains editor map: the Board station, plus catalogue stations within the
 * explorer locate radius of that stop.
 */
export const trainsMapStations = (
  stations: readonly {
    id: string
    name: string
    lat?: number
    lon?: number
    modes?: readonly string[]
    lines?: readonly string[]
    aliasIds?: readonly string[]
  }[],
  stopId: string | null,
  near: { lat: number; lon: number } | undefined,
  radiusMeters = EXPLORER_LOCATE_RADIUS_METERS
): ExplorerPoint[] => {
  const selected = (station: { id: string; aliasIds?: readonly string[] }) =>
    Boolean(
      stopId && (station.id === stopId || station.aliasIds?.includes(stopId))
    )
  const nearby = (station: { lat?: number; lon?: number }) =>
    Boolean(
      near &&
      typeof station.lat === "number" &&
      typeof station.lon === "number" &&
      distanceMeters(near.lat, near.lon, station.lat, station.lon) <=
        radiusMeters
    )
  return stations
    .filter((station) => selected(station) || nearby(station))
    .map(stationToExplorerPoint)
    .filter(
      (point) => typeof point.lat === "number" && typeof point.lon === "number"
    )
}

export type LabelAnchor =
  | "top"
  | "bottom"
  | "left"
  | "right"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"

/** Every place a name may sit around its mark, most wanted first after the inward one. */
export const LABEL_ANCHORS: readonly LabelAnchor[] = [
  "top",
  "bottom",
  "left",
  "right",
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
]

/** The inward anchor first, then every other side in LABEL_ANCHORS order. */
export const anchorsFrom = (inward: LabelAnchor): LabelAnchor[] => [
  inward,
  ...LABEL_ANCHORS.filter((anchor) => anchor !== inward),
]

/**
 * MapLibre `text-variable-anchor-offset` list: each anchor with its offset in
 * ems from the mark's centre (corners sit on the same radius).
 */
export const editorLabelAnchorOffsets = (
  anchors: readonly LabelAnchor[],
  offsetEm: number
): (LabelAnchor | [number, number])[] => {
  const d = Number((offsetEm * Math.SQRT1_2).toFixed(3))
  const offset: Record<LabelAnchor, [number, number]> = {
    top: [0, offsetEm],
    bottom: [0, -offsetEm],
    left: [offsetEm, 0],
    right: [-offsetEm, 0],
    "top-left": [d, d],
    "top-right": [-d, d],
    "bottom-left": [d, -d],
    "bottom-right": [-d, -d],
  }
  return anchors.flatMap((anchor) => [anchor, offset[anchor]])
}

/** Rough average glyph width of the map font, in ems (kept on the wide side). */
const GLYPH_EM = 0.6
const LINE_EM = 1.2

/**
 * A name's box on screen, px, wrapped the way the map wraps it (whole words
 * into lines of at most `maxWidthEm`). An estimate on the generous side, so a
 * side that only just fits is not offered.
 */
export const estimateLabelBox = (
  name: string,
  px: number,
  maxWidthEm = 8
): { w: number; h: number } => {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return { w: 0, h: 0 }
  const lines: number[] = []
  let line = 0
  for (const word of words) {
    const len = word.length
    const next = line === 0 ? len : line + 1 + len
    if (line > 0 && next * GLYPH_EM > maxWidthEm) {
      lines.push(line)
      line = len
    } else {
      line = next
    }
  }
  lines.push(line)
  return {
    w: Math.max(...lines) * GLYPH_EM * px,
    h: lines.length * LINE_EM * px,
  }
}

/**
 * The sides a name can take around its mark without running past the frame
 * (by `margin` px): the inward one first, then the rest. When none fits, the
 * inward side alone, as before.
 */
export const fittingAnchors = (
  at: { x: number; y: number },
  frame: { width: number; height: number },
  box: { w: number; h: number },
  offsetPx: number,
  inward: LabelAnchor,
  margin = 2
): LabelAnchor[] => {
  const { w, h } = box
  const d = offsetPx * Math.SQRT1_2
  const spans: Record<LabelAnchor, [number, number, number, number]> = {
    top: [at.x - w / 2, at.y + offsetPx, at.x + w / 2, at.y + offsetPx + h],
    bottom: [at.x - w / 2, at.y - offsetPx - h, at.x + w / 2, at.y - offsetPx],
    left: [at.x + offsetPx, at.y - h / 2, at.x + offsetPx + w, at.y + h / 2],
    right: [at.x - offsetPx - w, at.y - h / 2, at.x - offsetPx, at.y + h / 2],
    "top-left": [at.x + d, at.y + d, at.x + d + w, at.y + d + h],
    "top-right": [at.x - d - w, at.y + d, at.x - d, at.y + d + h],
    "bottom-left": [at.x + d, at.y - d - h, at.x + d + w, at.y - d],
    "bottom-right": [at.x - d - w, at.y - d - h, at.x - d, at.y - d],
  }
  const fits = (anchor: LabelAnchor) => {
    const [x0, y0, x1, y1] = spans[anchor]
    return (
      x0 >= margin &&
      y0 >= margin &&
      x1 <= frame.width - margin &&
      y1 <= frame.height - margin
    )
  }
  const anchors = anchorsFrom(inward).filter(fits)
  return anchors.length > 0 ? anchors : [inward]
}

/** How many of the nearest docks or stops the camera fits after "Near me". */
export const NEAR_ME_FIT_COUNT = 4

/**
 * After "Near me": a box around you and the nearest few points (docks or
 * stops), for the editor map to fly to. With none read yet, a small box
 * around you alone, so the map still moves to you at once.
 */
export const nearMeFitBounds = (
  origin: { lat: number; lon: number },
  points: readonly { lat?: number; lon?: number; name: string }[],
  count = NEAR_ME_FIT_COUNT
) => {
  const nearest = pointsByDistance(points, origin)
    .filter(
      (point): point is typeof point & { lat: number; lon: number } =>
        typeof point.lat === "number" && typeof point.lon === "number"
    )
    .slice(0, count)
  let west = origin.lon
  let east = origin.lon
  let south = origin.lat
  let north = origin.lat
  for (const point of nearest) {
    west = Math.min(west, point.lon)
    east = Math.max(east, point.lon)
    south = Math.min(south, point.lat)
    north = Math.max(north, point.lat)
  }
  // At least ~1 km across, so most of the 10-minute walk ring shows too.
  const minLat = 0.0045
  const minLon = 0.0072
  if (north - south < minLat * 2) {
    const mid = (north + south) / 2
    south = mid - minLat
    north = mid + minLat
  }
  if (east - west < minLon * 2) {
    const mid = (east + west) / 2
    west = mid - minLon
    east = mid + minLon
  }
  return { west, east, south, north }
}
