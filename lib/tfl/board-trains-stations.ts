import { placeLine } from "@/lib/tfl/board-customise"
import type { BoardSetupDraft } from "@/lib/tfl/board-setup-state"

/** Every station on the board, the first one (`stop`) first. */
export const boardStationIds = (draft: BoardSetupDraft): string[] =>
  draft.stopId ? [draft.stopId, ...draft.moreStopIds] : []

/**
 * Add or remove one station (several stations, `stop` plus `a.more`). Returns
 * null when it is a plain first pick or the last station leaving, which the
 * one station pick handles. Removing the first makes the next one first (N6).
 * The board keeps one line list (N1): an added station's lines join it, and a
 * removed station's lines leave it unless another station serves them.
 */
export const draftWithStationToggled = (
  current: BoardSetupDraft,
  stop: string,
  linesOf: (stopId: string) => readonly string[],
  nameOf: (stopId: string) => string | null
): BoardSetupDraft | null => {
  const all = boardStationIds(current)
  if (!all.includes(stop)) {
    if (all.length === 0) return null
    const lineIds =
      current.lineIds.length > 0
        ? [
            ...current.lineIds,
            ...linesOf(stop).filter((id) => !current.lineIds.includes(id)),
          ]
        : current.lineIds
    return { ...current, moreStopIds: [...current.moreStopIds, stop], lineIds }
  }
  const rest = all.filter((id) => id !== stop)
  const [first, ...more] = rest
  if (first === undefined) return null
  const served = new Set(rest.flatMap((id) => linesOf(id)))
  const lineIds = current.lineIds.filter((id) => served.has(id))
  return {
    ...current,
    stopId: first,
    stopName: first === current.stopId ? current.stopName : nameOf(first),
    moreStopIds: more,
    lineIds: lineIds.length > 0 ? lineIds : [],
  }
}

/** Move one station to `index`; the station now first becomes `stop` (lines unchanged). */
export const draftWithStationPlaced = (
  current: BoardSetupDraft,
  stop: string,
  index: number,
  nameOf: (stopId: string) => string | null
): BoardSetupDraft => {
  const [first, ...more] = placeLine(boardStationIds(current), stop, index)
  if (!first) return current
  return {
    ...current,
    stopId: first,
    stopName: first === current.stopId ? current.stopName : nameOf(first),
    moreStopIds: more,
  }
}

type Box = { west: number; east: number; south: number; north: number }

/** About 1 km across at London's latitude: the least a result frame shows. */
export const MIN_RESULT_SPAN = { lon: 0.0145, lat: 0.009 } as const

/** Results further apart than this (about 3 km across, 2.5 km up) count as a wide frame. */
export const WIDE_FRAME_SPAN = { lon: 0.045, lat: 0.022 } as const

/** Widens a frame around its centre to at least the minimum span (one station is a point). */
export const withMinimumFrame = (box: Box | null | undefined): Box | undefined => {
  if (!box) return undefined
  const lonPad = Math.max(0, MIN_RESULT_SPAN.lon - (box.east - box.west)) / 2
  const latPad = Math.max(0, MIN_RESULT_SPAN.lat - (box.north - box.south)) / 2
  return {
    west: box.west - lonPad,
    east: box.east + lonPad,
    south: box.south - latPad,
    north: box.north + latPad,
  }
}
