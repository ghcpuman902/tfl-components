/**
 * Default views and selection helpers for the Board Customise editors.
 * Cycle hire opens around the Board stop; River boats open on the central
 * Thames. Geometry of markers stays in the shared map components.
 */

/** Board-stop centred view for Cycle hire (and later Trains / Buses). */
export const BOARD_STOP_MAP_ZOOM = 15

/**
 * Central Thames overview: Chelsea Harbour to Greenwich, so every central
 * river pier sits in frame on a 390-wide map.
 */
export const CENTRAL_THAMES_BOUNDS = {
  west: -0.175,
  east: 0.01,
  south: 51.478,
  north: 51.512,
} as const

export const CENTRAL_THAMES_VIEW = {
  lat:
    (CENTRAL_THAMES_BOUNDS.south + CENTRAL_THAMES_BOUNDS.north) / 2,
  lon: (CENTRAL_THAMES_BOUNDS.west + CENTRAL_THAMES_BOUNDS.east) / 2,
  zoom: 11.5,
} as const

export const pointInBounds = (
  point: { lat: number; lon: number },
  bounds = CENTRAL_THAMES_BOUNDS
) =>
  point.lat >= bounds.south &&
  point.lat <= bounds.north &&
  point.lon >= bounds.west &&
  point.lon <= bounds.east

export const boardStopView = (near: { lat: number; lon: number } | undefined) =>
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
