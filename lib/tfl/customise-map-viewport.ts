/**
 * Loading more pins as an editor map is panned: the view is cut into fixed
 * cells, each cell is read once and kept, and only the cells in view (padded
 * a little) are drawn. Pure helpers; the hooks live beside the editors.
 */

export type ViewBox = { west: number; south: number; east: number; north: number }

/** One cell: about 1.1 km north to south and 1 km east to west in London. */
export const CELL_LAT = 0.01
export const CELL_LON = 0.015
/** A circle this wide around a cell's centre covers the whole cell (half its diagonal is about 760 m). */
export const CELL_RADIUS_METERS = 800
/** Below this zoom a view holds too many cells to read on a pan. */
export const LOAD_MIN_ZOOM = 14
/** At most this many cells per settled view (a 1440 px map at zoom 14 needs about 12). */
export const MAX_CELLS = 16
/** Wait this long after the map stops before reading what it shows. */
export const SETTLE_MS = 300

export type Cell = { key: string; lat: number; lon: number; box: ViewBox }

const cellAt = (row: number, col: number): Cell => {
  const south = row * CELL_LAT
  const west = col * CELL_LON
  return {
    key: `${row}:${col}`,
    lat: south + CELL_LAT / 2,
    lon: west + CELL_LON / 2,
    box: { west, south, east: west + CELL_LON, north: south + CELL_LAT },
  }
}

/** The cells a view touches, nearest its centre first, capped at `max`. */
export const cellsInView = (view: ViewBox, max = MAX_CELLS): Cell[] => {
  const rows = [Math.floor(view.south / CELL_LAT), Math.floor(view.north / CELL_LAT)]
  const cols = [Math.floor(view.west / CELL_LON), Math.floor(view.east / CELL_LON)]
  const cells: Cell[] = []
  for (let row = rows[0]!; row <= rows[1]!; row++)
    for (let col = cols[0]!; col <= cols[1]!; col++) cells.push(cellAt(row, col))
  const lat = (view.south + view.north) / 2
  const lon = (view.west + view.east) / 2
  const away = (cell: Cell) => (cell.lat - lat) ** 2 + ((cell.lon - lon) * 0.62) ** 2
  return cells.sort((a, b) => away(a) - away(b)).slice(0, max)
}

export const inBox = (point: { lat?: number; lon?: number }, box: ViewBox) =>
  point.lat != null &&
  point.lon != null &&
  point.lat >= box.south &&
  point.lat < box.north &&
  point.lon >= box.west &&
  point.lon < box.east

/** The view grown by `share` of its size on every side, so a short pan finds pins already drawn. */
export const padView = (view: ViewBox, share = 0.25): ViewBox => {
  const dLat = (view.north - view.south) * share
  const dLon = (view.east - view.west) * share
  return {
    west: view.west - dLon,
    south: view.south - dLat,
    east: view.east + dLon,
    north: view.north + dLat,
  }
}
