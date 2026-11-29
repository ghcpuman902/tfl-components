/**
 * Official London River Services colours and on-map route geometry for the
 * River boats Customise editor. Colours come from TfL's published river map
 * (https://content.tfl.gov.uk/riverservices-map.pdf) and are not Colour
 * Standard tokens — the registry still has one River Services blue for the
 * mode. Lane geometry is derived from OpenStreetMap (ODbL).
 */

import { LINE_STATION_SEQUENCES } from "tfl-ts"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"
import thamesRiverLanes from "../../data/geography/thames-river-lanes.json"

/**
 * Per-route colours from TfL's official London River Services map:
 * https://content.tfl.gov.uk/riverservices-map.pdf
 */
export const RIVER_ROUTE_MAP_COLOURS = {
  rb1: "#4B4EAA",
  rb1OffPeak: "#8A83C9",
  rb4: "#9C533F",
  rb6: "#FBC63D",
  woolwichFerry: "#C61745",
} as const

export const WESTMINSTER_PIER_ID = "930GWMR"
export const BATTERSEA_POWER_STATION_PIER_ID = "930GBSP"

export type LngLat = readonly [number, number]

export type RiverRouteLine = {
  id: string
  color: string
  dashed?: boolean
  coordinates: LngLat[]
}

type LaneFeature = {
  properties: { role: string; fraction: number }
  geometry: { type: string; coordinates: number[][] }
}

const laneFeatures = (thamesRiverLanes as { features: LaneFeature[] }).features

const coordsOf = (fraction: number): LngLat[] => {
  const feature = laneFeatures.find(
    (lane) => Math.abs(lane.properties.fraction - fraction) < 1e-6
  )
  if (!feature) {
    throw new Error(`Missing Thames lane at fraction ${fraction}`)
  }
  return feature.geometry.coordinates.map(([lon, lat]) => [lon, lat] as LngLat)
}

/** OSM-derived lane at one-third of the bank-to-bank width (ODbL). */
export const THAMES_LANE_ONE_THIRD = coordsOf(1 / 3)
/** OSM-derived lane at two-thirds of the bank-to-bank width (ODbL). */
export const THAMES_LANE_TWO_THIRDS = coordsOf(2 / 3)

export const THAMES_RIVER_LANES_ATTRIBUTION = (
  thamesRiverLanes as { attribution: string }
).attribution

type XY = readonly [number, number]

const LAT0 = 51.49
const M_PER_DEG_LAT = 111_320
const M_PER_DEG_LON = 111_320 * Math.cos((LAT0 * Math.PI) / 180)

const toXY = ([lon, lat]: LngLat): XY => [
  lon * M_PER_DEG_LON,
  (lat - LAT0) * M_PER_DEG_LAT,
]
const toLngLat = ([x, y]: XY): LngLat => [
  x / M_PER_DEG_LON,
  y / M_PER_DEG_LAT + LAT0,
]

const hypot = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])

const lerp = (a: XY, b: XY, t: number): XY => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
]

const cumulative = (line: readonly XY[]): number[] => {
  const along = [0]
  for (let i = 1; i < line.length; i++) {
    along.push(along[i - 1]! + hypot(line[i - 1]!, line[i]!))
  }
  return along
}

const pointAt = (
  line: readonly XY[],
  along: readonly number[],
  d: number
): XY => {
  if (line.length === 0) return [0, 0]
  const total = along[along.length - 1] ?? 0
  const target = Math.min(Math.max(d, 0), total)
  for (let i = 1; i < line.length; i++) {
    if (along[i]! >= target) {
      const span = along[i]! - along[i - 1]!
      const t = span <= 0 ? 0 : (target - along[i - 1]!) / span
      return lerp(line[i - 1]!, line[i]!, t)
    }
  }
  return line[line.length - 1]!
}

const sliceLine = (
  line: readonly XY[],
  along: readonly number[],
  from: number,
  to: number
): XY[] => {
  if (to <= from) return []
  const out: XY[] = [pointAt(line, along, from)]
  for (let i = 0; i < line.length; i++) {
    const d = along[i]!
    if (d <= from || d >= to) continue
    out.push(line[i]!)
  }
  out.push(pointAt(line, along, to))
  return out
}

export type ProjectedPoint = {
  along: number
  closest: XY
  offset: number
}

export const projectPointOnLine = (
  line: readonly XY[],
  along: readonly number[],
  point: XY
): ProjectedPoint => {
  let best: ProjectedPoint = {
    along: 0,
    closest: line[0] ?? [0, 0],
    offset: Number.POSITIVE_INFINITY,
  }
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!
    const b = line[i]!
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const len2 = dx * dx + dy * dy
    const t =
      len2 === 0
        ? 0
        : Math.min(
            1,
            Math.max(
              0,
              ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / len2
            )
          )
    const closest: XY = [a[0] + dx * t, a[1] + dy * t]
    const offset = hypot(point, closest)
    if (offset < best.offset) {
      best = {
        along: (along[i - 1] ?? 0) + Math.sqrt(len2) * t,
        closest,
        offset,
      }
    }
  }
  return best
}

const quadratic = (start: XY, control: XY, end: XY, steps: number): XY[] => {
  const out: XY[] = []
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    const u = 1 - t
    out.push([
      u * u * start[0] + 2 * u * t * control[0] + t * t * end[0],
      u * u * start[1] + 2 * u * t * control[1] + t * t * end[1],
    ])
  }
  return out
}

const pushUnique = (path: XY[], points: readonly XY[]) => {
  for (const point of points) {
    const last = path[path.length - 1]
    if (last && hypot(last, point) < 0.5) continue
    path.push(point)
  }
}

/**
 * Follow `lane` and, near each pier, peel off along a quadratic to touch the
 * pier, then rejoin the lane.
 */
export const traceLaneWithPierApproaches = (
  lane: readonly LngLat[],
  piers: readonly LngLat[],
  approachMeters = 90
): LngLat[] => {
  if (lane.length < 2) return [...lane]
  const line = lane.map(toXY)
  const along = cumulative(line)
  const total = along[along.length - 1] ?? 0
  const projected = piers
    .map((pier) => {
      const xy = toXY(pier)
      const at = projectPointOnLine(line, along, xy)
      return { xy, ...at }
    })
    .filter((row) => row.offset < 800)
    .sort((a, b) => a.along - b.along)
  if (projected.length === 0) {
    return lane.map((point) => [point[0], point[1]] as LngLat)
  }

  const windowOf = (row: (typeof projected)[number], index: number) => {
    const before =
      index === 0 ? row.along : (row.along - projected[index - 1]!.along) / 2
    const after =
      index === projected.length - 1
        ? total - row.along
        : (projected[index + 1]!.along - row.along) / 2
    const reach = Math.min(
      Math.max(approachMeters, row.offset * 1.2),
      140,
      Math.max(36, before - 8),
      Math.max(36, after - 8)
    )
    return {
      leave: Math.max(0, row.along - reach),
      rejoin: Math.min(total, row.along + reach),
    }
  }

  const path: XY[] = []
  let cursor = Math.max(0, windowOf(projected[0]!, 0).leave)
  pushUnique(path, [pointAt(line, along, cursor)])

  for (let i = 0; i < projected.length; i++) {
    const row = projected[i]!
    const { leave, rejoin } = windowOf(row, i)
    if (leave > cursor) {
      pushUnique(path, sliceLine(line, along, cursor, leave))
    }
    const leavePt = pointAt(line, along, leave)
    const rejoinPt = pointAt(line, along, rejoin)
    pushUnique(path, quadratic(leavePt, row.closest, row.xy, 7))
    pushUnique(path, quadratic(row.xy, row.closest, rejoinPt, 7))
    cursor = rejoin
  }
  return path.map(toLngLat)
}

const riverLineStationIds = (lineId: string): string[] => {
  const sequence = Object.values(LINE_STATION_SEQUENCES).find(
    (entry) => entry.lineId === lineId && entry.modeName === "river-bus"
  )
  if (!sequence) return []
  const ids = new Set<string>()
  for (const route of sequence.orderedRoutes) {
    for (const id of route.stationIds) ids.add(id)
  }
  return [...ids]
}

const coordsById = (piers: readonly ExplorerPoint[]): Map<string, LngLat> => {
  const map = new Map<string, LngLat>()
  for (const pier of piers) {
    if (typeof pier.lat !== "number" || typeof pier.lon !== "number") continue
    map.set(pier.id, [pier.lon, pier.lat])
  }
  return map
}

export type OrderedPier = { id: string; along: number; coord: LngLat }

export const orderPiersAlongLane = (
  ids: readonly string[],
  coords: ReadonlyMap<string, LngLat>,
  lane: readonly LngLat[]
): OrderedPier[] => {
  if (lane.length < 2) return []
  const line = lane.map(toXY)
  const along = cumulative(line)
  const rows: OrderedPier[] = []
  for (const id of ids) {
    const coord = coords.get(id)
    if (!coord) continue
    const at = projectPointOnLine(line, along, toXY(coord))
    if (at.offset > 800) continue
    rows.push({ id, along: at.along, coord })
  }
  rows.sort((a, b) => a.along - b.along)
  return rows
}

/**
 * Official map: RB1 daily is Westminster to Barking Riverside; the weekday
 * off-peak extension is Westminster to Battersea Power Station. Topology does
 * not mark off-peak separately, so the split is those piers on the RB1
 * sequences that sit at or west of Westminster along the river (Battersea
 * Power Station, Vauxhall St George Wharf, Millbank, plus Westminster) versus
 * Westminster and every RB1 pier at or east of it.
 */
export const splitRb1AtWestminster = (
  ordered: readonly OrderedPier[]
): { daily: OrderedPier[]; offPeak: OrderedPier[] } => {
  const west = ordered.find((row) => row.id === WESTMINSTER_PIER_ID)
  if (!west) return { daily: [...ordered], offPeak: [] }
  return {
    daily: ordered.filter((row) => row.along >= west.along - 1),
    offPeak: ordered.filter((row) => row.along <= west.along + 1),
  }
}

const pathFor = (
  lane: readonly LngLat[],
  piers: readonly OrderedPier[]
): LngLat[] =>
  traceLaneWithPierApproaches(
    lane,
    piers.map((pier) => pier.coord)
  )

const woolwichFerryPath = (coords: ReadonlyMap<string, LngLat>): LngLat[] => {
  const north = coords.get("930GWWC")
  const south = coords.get("930GWWS")
  if (!north || !south) return []
  return [north, south]
}

/** Underline colour for a river route chip (`rb1`, `woolwich-ferry`, …). */
export const riverRouteUnderlineColour = (lineId: string): string => {
  const id = lineId.trim().toLowerCase()
  if (id === "rb1") return RIVER_ROUTE_MAP_COLOURS.rb1
  if (id === "rb4") return RIVER_ROUTE_MAP_COLOURS.rb4
  if (id === "rb6") return RIVER_ROUTE_MAP_COLOURS.rb6
  if (id === "woolwich-ferry" || id === "wf") {
    return RIVER_ROUTE_MAP_COLOURS.woolwichFerry
  }
  return RIVER_ROUTE_MAP_COLOURS.rb1
}

/** Route polylines for the River editor map, or an empty list until coords are ready. */
export const buildRiverRouteLines = (
  piers: readonly ExplorerPoint[]
): RiverRouteLine[] => {
  const coords = coordsById(piers)
  if (coords.size === 0) return []

  const rb1 = orderPiersAlongLane(
    riverLineStationIds("rb1"),
    coords,
    THAMES_LANE_ONE_THIRD
  )
  const { daily, offPeak } = splitRb1AtWestminster(rb1)
  const rb4 = orderPiersAlongLane(
    riverLineStationIds("rb4"),
    coords,
    THAMES_LANE_ONE_THIRD
  )
  const rb6 = orderPiersAlongLane(
    riverLineStationIds("rb6"),
    coords,
    THAMES_LANE_TWO_THIRDS
  )
  const ferry = woolwichFerryPath(coords)

  const lines: RiverRouteLine[] = []
  const dailyPath = pathFor(THAMES_LANE_ONE_THIRD, daily)
  if (dailyPath.length >= 2) {
    lines.push({
      id: "rb1",
      color: RIVER_ROUTE_MAP_COLOURS.rb1,
      coordinates: dailyPath,
    })
  }
  const offPeakPath = pathFor(THAMES_LANE_ONE_THIRD, offPeak)
  if (offPeakPath.length >= 2) {
    lines.push({
      id: "rb1-off-peak",
      color: RIVER_ROUTE_MAP_COLOURS.rb1OffPeak,
      dashed: true,
      coordinates: offPeakPath,
    })
  }
  const rb4Path = pathFor(THAMES_LANE_ONE_THIRD, rb4)
  if (rb4Path.length >= 2) {
    lines.push({
      id: "rb4",
      color: RIVER_ROUTE_MAP_COLOURS.rb4,
      coordinates: rb4Path,
    })
  }
  const rb6Path = pathFor(THAMES_LANE_TWO_THIRDS, rb6)
  if (rb6Path.length >= 2) {
    lines.push({
      id: "rb6",
      color: RIVER_ROUTE_MAP_COLOURS.rb6,
      coordinates: rb6Path,
    })
  }
  if (ferry.length >= 2) {
    lines.push({
      id: "woolwich-ferry",
      color: RIVER_ROUTE_MAP_COLOURS.woolwichFerry,
      dashed: true,
      coordinates: ferry,
    })
  }
  return lines
}
