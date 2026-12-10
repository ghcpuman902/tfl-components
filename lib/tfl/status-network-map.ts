import { TRANSIT_GEOMETRY_PUBLIC_ASSETS } from "@/lib/tfl/geography-credits"
import type { LngLat, RiverRouteLine } from "@/lib/tfl/river-route-map"

/** One drawn piece of a line on the whole-network map. */
export type NetworkSegment = {
  lineId: string
  /** Brand colour from the vendored geometry (sRGB hex). */
  color: string
  coordinates: readonly LngLat[]
}

type GeometryFeature = {
  properties?: { lineId?: string; color?: string } | null
  geometry?:
    | { type: "LineString"; coordinates: number[][] }
    | { type: "MultiLineString"; coordinates: number[][][] }
    | null
}

const toLngLat = (points: number[][]): LngLat[] =>
  points.flatMap(([lng, lat]) =>
    lng === undefined || lat === undefined ? [] : [[lng, lat] as const]
  )

/** Every line's track as flat segments, from the vendored geometry bundles. */
export const networkSegmentsOf = (
  features: readonly GeometryFeature[]
): NetworkSegment[] =>
  features.flatMap((feature) => {
    const lineId = feature.properties?.lineId
    const color = feature.properties?.color
    const geometry = feature.geometry
    if (!lineId || !color || !geometry) return []
    const parts =
      geometry.type === "LineString"
        ? [geometry.coordinates]
        : geometry.coordinates
    return parts
      .filter((part) => part.length > 1)
      .map((part) => ({ lineId, color, coordinates: toLngLat(part) }))
  })

let networkLoad: Promise<NetworkSegment[]> | undefined

/** The whole Tube, Overground, Elizabeth line, DLR and tram network, loaded once. */
export const loadNetworkSegments = (): Promise<NetworkSegment[]> =>
  (networkLoad ??= Promise.all(
    TRANSIT_GEOMETRY_PUBLIC_ASSETS.map(async (asset) => {
      const response = await fetch(asset.url)
      if (!response.ok) throw new Error(`${asset.url}: ${response.status}`)
      const bundle = (await response.json()) as {
        lines?: { features?: GeometryFeature[] }
      }
      return networkSegmentsOf(bundle.lines?.features ?? [])
    })
  )
    .then((modes) => modes.flat())
    .catch((error: unknown) => {
      networkLoad = undefined
      throw error
    }))

/** Full-colour lines, with chosen and hovered lines painted last. */
export const statusNetworkRouteLines = (
  segments: readonly NetworkSegment[],
  chosen: ReadonlySet<string>,
  hovered: string | null,
  _dark: boolean
): RiverRouteLine[] => {
  const rank = (lineId: string) =>
    lineId === hovered ? 2 : chosen.has(lineId) ? 1 : 0
  return segments
    .map((segment, index) => ({ segment, index }))
    .sort(
      (a, b) =>
        rank(a.segment.lineId) - rank(b.segment.lineId) || a.index - b.index
    )
    .map(({ segment }) => ({
      id: segment.lineId,
      color: segment.color,
      arrows: false,
      coordinates: [...segment.coordinates],
    }))
}

type Box = { west: number; east: number; south: number; north: number }

/** About 1 km by 0.6 km in London, in degrees: the least a result frame shows. */
const MIN_FRAME = { lon: 0.0145, lat: 0.0054 } as const

/**
 * The box a set of station results is framed in: their bounds, widened to at
 * least about a kilometre across, so a single result still shows the streets
 * and stations around it rather than a close-up of one pin.
 */
export const resultFrame = (box: Box | null): Box | undefined => {
  if (!box) return undefined
  if (box.east - box.west >= MIN_FRAME.lon && box.north - box.south >= MIN_FRAME.lat)
    return box
  const lon = (box.west + box.east) / 2
  const lat = (box.south + box.north) / 2
  const halfLon = Math.max((box.east - box.west) / 2, MIN_FRAME.lon / 2)
  const halfLat = Math.max((box.north - box.south) / 2, MIN_FRAME.lat / 2)
  return {
    west: lon - halfLon,
    east: lon + halfLon,
    south: lat - halfLat,
    north: lat + halfLat,
  }
}
