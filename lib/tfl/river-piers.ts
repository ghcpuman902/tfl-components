/**
 * `r.stop` holds one pier id or several, comma-separated, in selection order
 * (`r.stop=930GWMP,930GTOW`). A single id is a one-pier list, so older
 * links read the same. Pure: no React / browser.
 */

import { parseBusStopIds, serializeBusStopIds } from "@/lib/tfl/board-bus-stops"
import { customiseSelectionReducer, EMPTY_SELECTION } from "@/lib/tfl/customise-selection"

/** The chosen piers, in order, from `r.stop` (or a draft's `riverStopId`). */
export const riverPierIds = (
  raw: string | readonly string[] | null | undefined
): string[] => parseBusStopIds(raw)

/** The `r.stop` value for these piers; `null` when none is left. */
export const serializeRiverPierIds = (
  ids: string | readonly string[] | null | undefined
): string | null => serializeBusStopIds(ids) ?? null

/** Adds the pier at the end, or takes it off when it is already chosen. */
export const toggleRiverPier = (
  raw: string | readonly string[] | null | undefined,
  pierId: string
): string | null => {
  const id = pierId.trim()
  const ids = riverPierIds(raw)
  if (!id) return serializeRiverPierIds(ids)
  const next = customiseSelectionReducer(
    { ...EMPTY_SELECTION, ids },
    { type: "toggle", id }
  )
  return serializeRiverPierIds(next.ids)
}

/** Arrivals for several piers, split by pier, in the chosen order. */
export const arrivalsByPier = <T extends { naptanId?: string | null }>(
  ids: readonly string[],
  rows: readonly T[]
): { id: string; rows: T[] }[] =>
  ids.map((id) => ({ id, rows: rows.filter((row) => row.naptanId === id) }))

type Box = { west: number; east: number; south: number; north: number }

/** About 1 km by 0.6 km: one pier keeps the river and its banks in view, not a street-level close-up. */
export const PIER_FRAME_MIN_SPAN = { lon: 0.016, lat: 0.006 } as const

/** Widens a frame around its centre to at least the minimum span (a single pier is a point). */
export const pierFrame = (box: Box | null | undefined): Box | undefined => {
  if (!box) return undefined
  const lonPad = Math.max(0, PIER_FRAME_MIN_SPAN.lon - (box.east - box.west)) / 2
  const latPad = Math.max(0, PIER_FRAME_MIN_SPAN.lat - (box.north - box.south)) / 2
  return {
    west: box.west - lonPad,
    east: box.east + lonPad,
    south: box.south - latPad,
    north: box.north + latPad,
  }
}
