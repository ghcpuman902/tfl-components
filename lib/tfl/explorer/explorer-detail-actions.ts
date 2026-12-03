"use server"

import { getExplorerCachedArrivals } from "@/lib/tfl/explorer/cached-arrivals"
import {
  getExplorerLineDetails,
  getExplorerTubeRailLines,
} from "@/lib/tfl/explorer/lines-tube-rail"
import { getExplorerTubeRailPoints } from "@/lib/tfl/explorer/points-tube-rail"
import { explorerIdsEqual, pointMatchesId } from "@/lib/tfl/explorer/selection"

export async function loadExplorerArrivals(stopPointId: string) {
  const point =
    typeof stopPointId === "string"
      ? getExplorerTubeRailPoints().find((item) =>
          pointMatchesId(item, stopPointId)
        )
      : undefined
  if (!point) throw new Error("Unknown station")
  return getExplorerCachedArrivals(point.id, point.displayName)
}

export async function loadExplorerLineDetails(
  lineId: string,
  direction: "inbound" | "outbound"
) {
  if (direction !== "inbound" && direction !== "outbound")
    throw new Error("Invalid direction")
  const line =
    typeof lineId === "string"
      ? getExplorerTubeRailLines().find((item) =>
          explorerIdsEqual(item.id, lineId)
        )
      : undefined
  if (!line) throw new Error("Unknown line")
  return getExplorerLineDetails(line.id, direction)
}
