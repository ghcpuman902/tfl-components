import { oklchCssToHex } from "@/lib/tfl/basemap-fills"
import { circlePolygon } from "@/lib/tfl/geo"

/** About ten minutes on foot at a typical London walking pace. */
export const WALK_RING_METERS = 800
export const WALK_RING_LABEL = "10 min walk"

/**
 * "Near me" marks. Only the dot carries colour: the standard location blue
 * with a white halo (a white ring in dark mode), so it never reads as a red
 * bus stop. The ring and its label are grey. Source of truth is oklch;
 * MapLibre paint does not parse oklch(), so each is converted to hex at
 * runtime by `userLocationPaint`.
 */
export const USER_LOCATION_OKLCH = {
  light: {
    dot: "oklch(0.5800 0.1900 259.00)",
    dotStroke: "oklch(1 0 0)",
    ring: "oklch(0.4400 0 0)",
    label: "oklch(0.4000 0 0)",
    labelHalo: "oklch(1 0 0)",
  },
  dark: {
    dot: "oklch(0.5800 0.1900 259.00)",
    dotStroke: "oklch(1 0 0)",
    ring: "oklch(0.7200 0 0)",
    label: "oklch(0.8500 0 0)",
    labelHalo: "oklch(0.1450 0 0)",
  },
} as const

/** Dot radius and its white halo, px: the label collision box covers both. */
export const USER_DOT_RADIUS_PX = 7
export const USER_DOT_HALO_PX = 3
/** Side of the invisible box that keeps stop and dock names off the dot. */
export const USER_DOT_COLLISION_PX = 2 * (USER_DOT_RADIUS_PX + USER_DOT_HALO_PX) + 4

export const userLocationPaint = (dark: boolean) => {
  const tone = USER_LOCATION_OKLCH[dark ? "dark" : "light"]
  return {
    dot: oklchCssToHex(tone.dot),
    dotStroke: oklchCssToHex(tone.dotStroke),
    ring: oklchCssToHex(tone.ring),
    label: oklchCssToHex(tone.label),
    labelHalo: oklchCssToHex(tone.labelHalo),
  }
}

export const walkRingCollection = (
  lon: number,
  lat: number,
  radiusMeters = WALK_RING_METERS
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

/** Where on the ring the label may sit, in order of preference: top, bottom, right, left. */
export const ringLabelCandidates = (
  lon: number,
  lat: number,
  radiusMeters = WALK_RING_METERS
): [number, number][] => {
  const ring = circlePolygon(lon, lat, radiusMeters, 4).coordinates[0]!
  // circlePolygon starts at north and runs clockwise: N, E, S, W.
  return [ring[0]!, ring[2]!, ring[1]!, ring[3]!] as [number, number][]
}

type Box = { left: number; top: number; right: number; bottom: number }

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

/**
 * The first candidate (screen px) whose label box sits wholly inside the map
 * with a margin and clear of every marker; none when nothing fits cleanly.
 */
export const pickRingLabelSpot = (
  candidates: readonly { x: number; y: number }[],
  size: { width: number; height: number },
  label: { width: number; height: number },
  markers: readonly { x: number; y: number }[],
  markerRadius = 16,
  margin = 8
): number => {
  for (const [index, spot] of candidates.entries()) {
    const box: Box = {
      left: spot.x - label.width / 2,
      right: spot.x + label.width / 2,
      top: spot.y - label.height / 2,
      bottom: spot.y + label.height / 2,
    }
    if (
      box.left < margin ||
      box.top < margin ||
      box.right > size.width - margin ||
      box.bottom > size.height - margin
    )
      continue
    const hit = markers.some((marker) =>
      overlaps(box, {
        left: marker.x - markerRadius,
        right: marker.x + markerRadius,
        top: marker.y - markerRadius,
        bottom: marker.y + markerRadius,
      })
    )
    if (!hit) return index
  }
  return -1
}
