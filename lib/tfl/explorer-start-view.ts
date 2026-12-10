import { distanceMeters, MAP_SELECTED_ZOOM } from "@/lib/tfl/geo"

export type StartViewPoint = {
  id: string
  lat?: number
  lon?: number
  aliasIds?: readonly string[]
  arrivalsStopIds?: readonly string[]
}

export type StartView = { lat: number; lon: number; zoom: number }

/**
 * Central London at a zoom where the Tube and rail lines and several
 * stations show together. Used when nothing says where the user is.
 */
export const CENTRAL_LONDON_VIEW: StartView = {
  lat: 51.5099,
  lon: -0.1337,
  zoom: 12.5,
}

/** Central London for bus stops and docks, which draw as dots from this zoom. */
export const CENTRAL_LONDON_STOPS_VIEW: StartView = {
  ...CENTRAL_LONDON_VIEW,
  zoom: 14,
}

/** Farther than this from every point, a granted location says nothing useful. */
export const START_VIEW_MAX_DISTANCE_M = 30_000

const hasPosition = (
  point: StartViewPoint
): point is StartViewPoint & { lat: number; lon: number } =>
  typeof point.lat === "number" && typeof point.lon === "number"

const matchesId = (point: StartViewPoint, id: string) =>
  point.id === id ||
  (point.aliasIds ?? []).includes(id) ||
  (point.arrivalsStopIds ?? []).includes(id)

/** The first of `ids` (in order) that is one of the points, with a position. */
export const pointForIds = <T extends StartViewPoint>(
  points: readonly T[],
  ids: readonly string[]
): (T & { lat: number; lon: number }) | undefined => {
  for (const id of ids) {
    const found = points.find(
      (point) => hasPosition(point) && matchesId(point, id)
    )
    if (found && hasPosition(found))
      return found as T & { lat: number; lon: number }
  }
  return undefined
}

/** The point nearest to `origin`, or none when all are farther than `maxM`. */
export const nearestPoint = <T extends StartViewPoint>(
  points: readonly T[],
  origin: { lat: number; lon: number },
  maxM = START_VIEW_MAX_DISTANCE_M
): (T & { lat: number; lon: number }) | undefined => {
  let best: (T & { lat: number; lon: number }) | undefined
  let bestM = Number.POSITIVE_INFINITY
  for (const point of points) {
    if (!hasPosition(point)) continue
    const metres = distanceMeters(origin.lat, origin.lon, point.lat, point.lon)
    if (metres < bestM) {
      best = point as T & { lat: number; lon: number }
      bestM = metres
    }
  }
  return best && bestM <= maxM ? best : undefined
}

export type StartViewInput = {
  points: readonly StartViewPoint[]
  /** Ids saved on the Board for this kind of point, most important first. */
  boardIds?: readonly string[]
  /** Where the user is, only if they have already allowed location. */
  grantedLocation?: { lat: number; lon: number } | null
  /** The point the user chose (not a default pick). */
  chosenId?: string | null
  /** When none of the above applies. */
  fallback?: StartView
  /** Zoom once a point is known. */
  zoom?: number
}

/**
 * Where an Explorer map opens, so it is never empty or on an arbitrary row:
 * the Board's saved location, then the nearest point to a location the user
 * has already allowed, then the point they chose, else the fallback.
 */
export const resolveExplorerStartView = ({
  points,
  boardIds = [],
  grantedLocation,
  chosenId,
  fallback = CENTRAL_LONDON_VIEW,
  zoom = MAP_SELECTED_ZOOM,
}: StartViewInput): StartView => {
  const atPoint = (point: { lat: number; lon: number }): StartView => ({
    lat: point.lat,
    lon: point.lon,
    zoom,
  })
  const saved = pointForIds(points, boardIds)
  if (saved) return atPoint(saved)
  if (grantedLocation) {
    const near = nearestPoint(points, grantedLocation)
    if (near) return atPoint(near)
  }
  if (chosenId) {
    const chosen = pointForIds(points, [chosenId])
    if (chosen) return atPoint(chosen)
  }
  return fallback
}
