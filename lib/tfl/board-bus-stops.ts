/**
 * `b.stop` holds one bus stop id or several, comma-separated
 * (`b.stop=490G1,490G2`). A single id is still a one-stop list, so every
 * older link parses to the same board. Pure: no React / browser.
 */

import { compareBusRouteNames } from "@/lib/tfl/arrivals-route-sort"
import { parseRouteIdList } from "@/lib/tfl/board-panels"
import { routesOf, type StopRoutes } from "@/lib/tfl/customise-selection"

/** How many of the nearest stops a new board shows. */
export const NEAREST_BUS_STOPS = 2

/** TfL stop, station and pier ids are letters and digits only; anything else in a link is junk. */
const STOP_ID_SHAPE = /^[A-Za-z0-9]+$/

export const parseBusStopIds = (
  raw: string | readonly string[] | null | undefined
): string[] => {
  const parts = typeof raw === "string" ? raw.split(",") : (raw ?? [])
  return [
    ...new Set(
      parts.map((id) => id.trim()).filter((id) => STOP_ID_SHAPE.test(id))
    ),
  ]
}

/** `undefined` for no stops, so the param is left out of the link. */
export const serializeBusStopIds = (
  ids: string | readonly string[] | null | undefined
): string | undefined => {
  const list = parseBusStopIds(ids)
  return list.length > 0 ? list.join(",") : undefined
}

/**
 * What the Board's bus read asks for. One stop is exactly the old read
 * (`stopPointId` alone, the single-stop path); only two or more stops read
 * each stop and merge.
 */
export const busArrivalsRequest = (
  raw: string | null | undefined
): { stopPointId: string; stopPointIds?: string[]; siteEachStop: boolean } => {
  const ids = parseBusStopIds(raw)
  const [first = ""] = ids
  if (ids.length < 2) return { stopPointId: first, siteEachStop: false }
  return { stopPointId: first, stopPointIds: ids, siteEachStop: true }
}

/**
 * `b.sr`: the routes shown at each stop, `stopId:route.route`, stops separated
 * by commas. A stop with no `:` list shows every route.
 */
export const parseBusStopRoutes = (
  raw: string | null
): { stopIds: string[]; routes: StopRoutes } => {
  const entries = (raw ?? "").split(",").flatMap((part) => {
    const [id = "", list] = part.split(":")
    if (!id.trim()) return []
    const routes = parseRouteIdList(list?.replaceAll(".", ",") ?? null)
    return [{ id: id.trim(), routes }]
  })
  return {
    stopIds: parseBusStopIds(entries.map((entry) => entry.id)),
    routes: Object.fromEntries(
      entries.flatMap(({ id, routes }) => (routes ? [[id, routes]] : []))
    ),
  }
}

/** `undefined` when every stop shows every route, so the param is left out. */
export const serializeBusStopRoutes = (
  stopIds: readonly string[],
  routes: StopRoutes | undefined
): string | undefined => {
  if (!stopIds.some((id) => routesOf(routes, id))) return undefined
  return stopIds
    .map((id) => {
      const list = parseRouteIdList(routesOf(routes, id)?.join(",") ?? null)
      return list ? `${id}:${list.join(".")}` : id
    })
    .join(",")
}

/** An older link's board-wide `b.routes`, as each stop's own list. */
export const busStopRoutesFromBoardWide = (
  stopIds: readonly string[],
  routes: readonly string[] | undefined
): StopRoutes =>
  routes?.length
    ? Object.fromEntries(stopIds.map((id) => [id, [...routes]]))
    : {}

type BusPanelRow = { lineId?: string; lineName?: string; naptanId?: string }

const routeKey = (row: BusPanelRow) =>
  (row.lineId || row.lineName || "").toLowerCase()

/** The chosen stop a row belongs to; a lone stop owns every row read for it. */
const rowStop = (row: BusPanelRow, stopIds: readonly string[]) =>
  row.naptanId && stopIds.includes(row.naptanId)
    ? row.naptanId
    : stopIds.length === 1
      ? stopIds[0]
      : undefined

/** Keep a card for every selected stop, including stops with no arrivals. */
export const splitBusPanelRows = <T extends BusPanelRow>(
  rows: readonly T[],
  stopIds: readonly string[],
  routes: StopRoutes | undefined
) => stopIds.map((id) => ({
  id,
  rows: orderBusPanelRows(
    rows.filter((row) => rowStop(row, stopIds) === id),
    [id],
    routes
  ),
}))

/** Rows whose route their own stop shows. */
export const filterBusStopRoutes = <T extends BusPanelRow>(
  rows: readonly T[],
  stopIds: readonly string[],
  routes: StopRoutes | undefined
): readonly T[] =>
  rows.filter((row) => {
    const stop = rowStop(row, stopIds)
    // A row of no known stop stays if any chosen stop would show its route.
    const lists = (stop ? [stop] : stopIds).map((id) => routesOf(routes, id))
    return (
      lists.length === 0 ||
      lists.some(
        (list) =>
          !list ||
          list.some((item) => {
            const route = item.toLowerCase()
            return (
              route === (row.lineId ?? "").toLowerCase() ||
              route === (row.lineName ?? "").toLowerCase()
            )
          })
      )
    )
  })

/**
 * The route order the Board's bus panel shows, as the customise editor lists
 * it: the first stop in `b.stop` order, then the next. A stop's routes are in
 * its own list's dragged order, or in number order when it shows them all.
 */
export const busPanelRouteOrder = (
  rows: readonly BusPanelRow[],
  stopIds: readonly string[],
  routes: StopRoutes | undefined
): string[] => {
  const names = (stop: string | undefined) =>
    rows
      .filter((row) => rowStop(row, stopIds) === stop && routeKey(row))
      .sort((a, b) =>
        compareBusRouteNames(
          a.lineName || a.lineId || "",
          b.lineName || b.lineId || ""
        )
      )
      .map(routeKey)
  return [
    ...new Set([
      ...stopIds.flatMap(
        (id) =>
          routesOf(routes, id)?.map((route) => route.toLowerCase()) ?? names(id)
      ),
      ...names(undefined),
    ]),
  ]
}

/**
 * The Board's bus rows in panel order: filtered to each stop's routes, then
 * grouped by route in `busPanelRouteOrder`, each route's own rows keeping
 * their order. Pair with `groupBy="route"` and `groupSortBy="source"` on
 * BusArrivalsBoard.
 */
export const orderBusPanelRows = <T extends BusPanelRow>(
  rows: readonly T[],
  stopIds: readonly string[],
  routes: StopRoutes | undefined
): T[] => {
  const kept = filterBusStopRoutes(rows, stopIds, routes)
  const order = busPanelRouteOrder(kept, stopIds, routes)
  const rank = (row: T) => {
    const byId = order.indexOf((row.lineId ?? "").toLowerCase())
    const at = byId >= 0 ? byId : order.indexOf((row.lineName ?? "").toLowerCase())
    return at < 0 ? order.length : at
  }
  return kept
    .map((row, index) => ({ row, index, rank: rank(row) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ row }) => row)
}

/** Several stops' arrivals as one list, soonest first. */
export const mergeArrivalsByTime = <T extends { timeToStation?: number }>(
  lists: readonly (readonly T[])[]
): T[] =>
  lists
    .flat()
    .sort(
      (a, b) =>
        (a.timeToStation ?? Number.POSITIVE_INFINITY) -
        (b.timeToStation ?? Number.POSITIVE_INFINITY)
    )
