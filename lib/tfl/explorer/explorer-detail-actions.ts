"use server"

import { getExplorerCachedArrivals } from "@/lib/tfl/explorer/cached-arrivals"
import {
  getExplorerLineDetails,
  getExplorerTubeRailLines,
} from "@/lib/tfl/explorer/lines-tube-rail"
import { getExplorerTubeRailPoints } from "@/lib/tfl/explorer/points-tube-rail"
import { getExplorerFeaturedBusStops } from "@/lib/tfl/explorer/points-bus"
import { getExplorerRiverPiers } from "@/lib/tfl/explorer/points-river"
import { getExplorerBusLines } from "@/lib/tfl/explorer/lines-bus"
import { getExplorerRiverLines } from "@/lib/tfl/explorer/lines-river"
import { explorerIdsEqual, pointMatchesId } from "@/lib/tfl/explorer/selection"

export async function loadExplorerArrivals(
  domain: "tube-rail" | "bus" | "river",
  stopPointId: string
) {
  if (typeof stopPointId !== "string") throw new Error("Unknown station")
  if (domain === "tube-rail") {
    const point = getExplorerTubeRailPoints().find((item) =>
      pointMatchesId(item, stopPointId)
    )
    if (!point) throw new Error("Unknown station")
    return getExplorerCachedArrivals(point.id, point.displayName)
  }
  const points =
    domain === "bus"
      ? (await getExplorerFeaturedBusStops()).stops
      : domain === "river"
        ? await getExplorerRiverPiers()
        : []
  const point = points.find((item) => explorerIdsEqual(item.id, stopPointId))
  if (!point) throw new Error("Unknown station")
  return getExplorerCachedArrivals(point.id, point.name)
}

export async function loadExplorerLineDetails(
  domain: "tube-rail" | "bus" | "river",
  lineId: string,
  direction: "inbound" | "outbound"
) {
  if (direction !== "inbound" && direction !== "outbound")
    throw new Error("Invalid direction")
  const lines =
    domain === "tube-rail"
      ? getExplorerTubeRailLines()
      : domain === "bus"
        ? await getExplorerBusLines()
        : domain === "river"
          ? getExplorerRiverLines()
          : []
  const line =
    typeof lineId === "string"
      ? lines.find((item) => explorerIdsEqual(item.id, lineId))
      : undefined
  if (!line) throw new Error("Unknown line")
  return getExplorerLineDetails(line.id, direction)
}
