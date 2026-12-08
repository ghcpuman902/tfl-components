/**
 * Line status "My stations": the lines at the board's Trains stations first,
 * then the rest of the network. Pure, so the board and Customise agree.
 */

import { LINE_ORDER } from "tfl-ts"
import { boardSlotsInclude, resolveBoardSlots } from "@/lib/tfl/board-panels"
import {
  lookupBoardStationLines,
  type BoardStationLinesIndex,
} from "@/lib/tfl/board-station-lines"
import type { BoardConfig } from "@/lib/tfl/board-url-state"

export type MyStationsState = {
  added: readonly string[]
  removed: readonly string[]
  order: readonly string[] | null
}

export const myStationsList = (
  stationLines: readonly string[],
  state: MyStationsState
): string[] => {
  const base = (stationLines.length ? stationLines : LINE_ORDER).filter(
    (id) => !state.removed.includes(id)
  )
  const available = [...new Set([...base, ...state.added])]
  const ordered = (state.order ?? []).filter((id) => available.includes(id))
  return [...new Set([...ordered, ...available])]
}

export const allLinesList = (
  saved: readonly string[] | null,
  defaultOrder: readonly string[]
): string[] => [...(saved ?? defaultOrder)]

export const isMyStationsDefault = (
  stationLines: readonly string[],
  state: MyStationsState
): boolean => {
  const actual = myStationsList(stationLines, state)
  const defaults = stationLines.length ? stationLines : LINE_ORDER
  return actual.length === defaults.length && actual.every((id, i) => id === defaults[i])
}

export const addMyStationsLine = (state: MyStationsState, id: string): MyStationsState => ({
  ...state,
  added: [...new Set([...state.added, id])],
  removed: state.removed.filter((line) => line !== id),
})

export const removeMyStationsLine = (
  state: MyStationsState,
  id: string,
  stationLines: readonly string[]
): MyStationsState => ({
  added: state.added.filter((line) => line !== id),
  removed: (stationLines.length ? stationLines : LINE_ORDER).includes(id)
    ? [...new Set([...state.removed, id])]
    : state.removed,
  order: state.order?.filter((line) => line !== id) ?? null,
})

export const reorderMyStationsLines = (state: MyStationsState, order: readonly string[]): MyStationsState => ({
  ...state,
  order: [...order],
})

/** My stations' first part: each station's lines, de-duplicated, that the status feed reports. */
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
 * The status order the board shows: the user's own (`s.lines`),
 * else its Trains stations first, or only those lines when selection is enabled.
 */
export const boardStatusLineOrder = (
  config: Pick<BoardConfig, "stop" | "slots" | "arrivals" | "status">,
  index: BoardStationLinesIndex
): readonly string[] => {
  if (config.status.lines?.length) return config.status.lines
  const stationLines = boardTrainsStationLines(config, index)
  const only = stationStatusLines(stationLines)
  return config.status.overview === "selection" && only.length > 0
    ? only
    : stationStatusOrder(stationLines)
}

export const boardStatusDetailLineIds = (
  config: Pick<BoardConfig, "stop" | "slots" | "arrivals" | "status">,
  index: BoardStationLinesIndex,
  servingLineIds?: readonly string[]
): readonly string[] | undefined => {
  if (config.status.lines?.length) return config.status.lines
  if (config.status.overview === "selection") {
    const stations = stationStatusLines(boardTrainsStationLines(config, index))
    if (stations.length) return stations
  }
  return servingLineIds?.length ? servingLineIds : undefined
}

/** The URL contains the active list so that shared boards render the same lines. */
export const statusConfigFromLists = (
  tab: "stations" | "all",
  stations: MyStationsState,
  all: readonly string[] | null,
  stationLines: readonly (readonly string[])[]
): BoardConfig["status"] => ({
  lines: tab === "stations"
    ? myStationsList(stationStatusLines(stationLines), stations)
    : allLinesList(all, stationStatusOrder(stationLines)),
  overview: "selection",
  list: tab,
})
