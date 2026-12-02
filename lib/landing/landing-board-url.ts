/**
 * The landing page keeps the picked stop in the URL with the Board's hash
 * format (`#stop=…&stopName=…`, or `#p1=bus&b.stop=…` for a bus stop).
 * A bare path is King's Cross, the page's default.
 */
import { hasLandingSpaceHash } from "@/lib/landing/space-hash"
import { parseBusStopIds } from "@/lib/tfl/board-bus-stops"
import {
  boardHashFromConfig,
  hashHasBoardConfig,
  parseBoardConfig,
} from "@/lib/tfl/board-url-state"
import { routesOf } from "@/lib/tfl/customise-selection"
import type { ExplorerTubeRailPoint } from "@/lib/tfl/explorer/common"
import { stationHitOf, type PlaceHit } from "@/lib/tfl/homepage-live/search"

/** Hash for a picked stop, or `""` for the page default (King's Cross). */
export const landingHashFromSelection = (
  selection: PlaceHit,
  defaultStationId: string
): string => {
  if (isDefaultLandingSelection(selection, defaultStationId)) return ""
  if (selection.kind === "station") {
    return boardHashFromConfig({
      stop: selection.id,
      stopName: selection.name,
    })
  }
  return boardHashFromConfig({
    stopName: selection.name,
    bus: { stop: selection.id },
    slots: { p1: ["bus"], p2: [] },
  })
}

export const isDefaultLandingSelection = (
  selection: PlaceHit,
  defaultStationId: string
): boolean => selection.kind === "station" && selection.id === defaultStationId

/** Resolve a Board hash to a landing selection. Bare or `#space` is default. */
export const selectionFromLandingHash = (
  hash: string,
  stations: readonly ExplorerTubeRailPoint[],
  defaultStationId: string
): PlaceHit | null => {
  if (!hash || hasLandingSpaceHash(hash) || !hashHasBoardConfig(hash)) {
    return null
  }
  const parsed = parseBoardConfig(hash)
  const busIds = parseBusStopIds(parsed.bus.stop)
  if (busIds[0]) {
    return {
      kind: "bus",
      id: busIds[0],
      name: parsed.stopName?.trim() || busIds[0],
      routes: [...(routesOf(parsed.bus.stopRoutes, busIds[0]) ?? [])],
    }
  }
  if (parsed.stop) {
    const point = stations.find((station) => station.id === parsed.stop)
    if (point) return stationHitOf(point)
    return {
      kind: "station",
      id: parsed.stop,
      name: parsed.stopName?.trim() || parsed.stop,
      lines: [],
      stopIds: [parsed.stop],
    }
  }
  return null
}

export const defaultLandingSelection = (
  stations: readonly ExplorerTubeRailPoint[],
  defaultStationId: string
): PlaceHit => {
  const fallback =
    stations.find((station) => station.id === defaultStationId) ?? stations[0]
  if (!fallback) {
    return {
      kind: "station",
      id: defaultStationId,
      name: "King's Cross St. Pancras",
      lines: [],
      stopIds: [defaultStationId],
    }
  }
  return stationHitOf(fallback)
}
