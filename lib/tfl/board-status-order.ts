/**
 * Line status "By station": the lines at the board's Trains stations first,
 * then the rest of the network. Pure, so the board and Customise agree.
 */

import { LINE_ORDER } from "tfl-ts"
import { boardSlotsInclude, resolveBoardSlots } from "@/lib/tfl/board-panels"
import {
  lookupBoardStationLines,
  type BoardStationLinesIndex,
} from "@/lib/tfl/board-station-lines"
import type { BoardConfig } from "@/lib/tfl/board-url-state"

/** By station's first part: each station's lines, de-duplicated, that the status feed reports. */
export const stationStatusLines = (
  stationLines: readonly (readonly string[])[],
  order: readonly string[] = LINE_ORDER
): string[] => {
  const known = new Set(order)
  return [...new Set(stationLines.flat())].filter((id) => known.has(id))
}

/**
 * Each station's lines in the order they are shown, de-duplicated, then every
 * other line in network order. Lines the status feed does not report are
 * skipped; no stations gives the whole network in network order.
 */
export const stationStatusOrder = (
  stationLines: readonly (readonly string[])[],
  order: readonly string[] = LINE_ORDER
): string[] => {
  const first = stationStatusLines(stationLines, order)
  const taken = new Set(first)
  return [...first, ...order.filter((id) => !taken.has(id))]
}

/**
 * The lines of each station in the board's Trains part (`stop`, then
 * `a.more`), as the Trains part shows them: `a.lines` when set, else the
 * station's own lines. Empty when Trains is not on the board.
 */
export const boardTrainsStationLines = (
  config: Pick<BoardConfig, "stop" | "slots" | "arrivals">,
  index: BoardStationLinesIndex
): string[][] => {
  const slots = resolveBoardSlots(config.slots.p1, config.slots.p2)
  const stop = config.stop?.trim()
  if (!stop || !boardSlotsInclude(slots, "rail")) return []
  const linesAt = (id: string) =>
    (lookupBoardStationLines(index, id) ?? []).map((line) => line.lineId)
  const shown = config.arrivals.lineOrder?.length
    ? [...config.arrivals.lineOrder]
    : linesAt(stop)
  return [shown, ...(config.arrivals.moreStops ?? []).map(linesAt)]
}

/**
 * The status order the board shows: the user's own (`s.lines`, "By line"),
 * else the lines at its Trains stations first ("By station").
 */
export const boardStatusLineOrder = (
  config: Pick<BoardConfig, "stop" | "slots" | "arrivals" | "status">,
  index: BoardStationLinesIndex
): readonly string[] =>
  config.status.lines?.length
    ? config.status.lines
    : stationStatusOrder(boardTrainsStationLines(config, index))
