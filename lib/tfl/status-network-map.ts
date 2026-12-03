import {
  hexToOklch,
  mapLineColorForBasemap,
  oklchToHex,
} from "@/lib/tfl/dark-line-colours"
import { BASEMAP_FILLS_OKLCH, oklchCssToHex } from "@/lib/tfl/basemap-fills"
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
  points.map((point) => [point[0], point[1]] as const)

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

/**
 * How far a line not on the board moves towards the map's paper (0 = brand,
 * 1 = paper). Less on the black night paper, where dim lines vanish sooner.
 */
export const STATUS_FADE = { light: 0.72, dark: 0.5 } as const

/**
 * A line not on the board, faded towards the basemap's land colour in OKLCH
 * (lightness eased to the paper's, chroma cut), then sRGB hex for MapLibre.
 * Dark maps start from the night colour the map would draw.
 */
export const fadedLineHex = (hex: string, dark: boolean): string => {
  const base = hexToOklch(mapLineColorForBasemap(hex, dark))
  const paper = hexToOklch(
    oklchCssToHex(BASEMAP_FILLS_OKLCH[dark ? "dark" : "light"].land)
  )
  const fade = STATUS_FADE[dark ? "dark" : "light"]
  return oklchToHex({
    L: base.L + (paper.L - base.L) * fade,
    C: base.C * (1 - fade),
    H: base.H,
  })
}

/**
 * Route lines for the Line status map: lines on the board in full colour,
 * the rest faded; while a line is hovered, every other line fades and the
 * hovered one draws on top. Later lines paint over earlier ones.
 */
export const statusNetworkRouteLines = (
  segments: readonly NetworkSegment[],
  chosen: ReadonlySet<string>,
  hovered: string | null,
  dark: boolean
): RiverRouteLine[] => {
  const strong = (lineId: string) =>
    hovered ? lineId === hovered : chosen.has(lineId)
  const rank = (lineId: string) =>
    lineId === hovered ? 2 : strong(lineId) ? 1 : 0
  return segments
    .map((segment, index) => ({ segment, index }))
    .sort(
      (a, b) =>
        rank(a.segment.lineId) - rank(b.segment.lineId) || a.index - b.index
    )
    .map(({ segment }) => ({
      id: segment.lineId,
      // The map shifts every colour for a dark basemap itself; the fade already
      // starts from the night colour, so the second shift only lifts it slightly.
      color: strong(segment.lineId)
        ? segment.color
        : fadedLineHex(segment.color, dark),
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
