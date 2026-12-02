"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import type { MapView } from "@/components/explorer/explorer-point-map"
import {
  getBoardBusStopsWithCoords,
  getCycleDocksAround,
  getBoardRiverPiersWithCoords,
  searchBoardCycleDocks,
} from "@/lib/tfl/board-place-search-action"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"
import { getNearbyBusStops } from "@/lib/tfl/actions"
import { busStopToExplorerPoint } from "@/lib/tfl/customise-editor-map"
import {
  CELL_RADIUS_METERS,
  LOAD_MIN_ZOOM,
  SETTLE_MS,
  cellsInView,
  inBox,
  padView,
} from "@/lib/tfl/customise-map-viewport"
import { busStopDots, PIN_MIN_ZOOM } from "@/lib/tfl/homepage-live/search-frame"
import {
  loadStopSearch,
  type StopRow,
  type StopSearchKit,
} from "@/lib/tfl/stop-index"

/** Nearby docks around the Board stop, for the Cycle hire map's default view. */
export const useNearbyCycleMapPoints = (
  near: { lat: number; lon: number } | undefined,
  selected: readonly (ExplorerPoint | undefined)[]
) => {
  const lat = near?.lat
  const lon = near?.lon
  const [nearby, setNearby] = useState<ExplorerPoint[] | null>(null)
  useEffect(() => {
    let live = true
    const origin =
      lat != null && lon != null ? { lat, lon } : undefined
    void searchBoardCycleDocks("", origin).then((result) => {
      if (live) setNearby(result.ok ? result.docks : [])
    })
    return () => {
      live = false
    }
  }, [lat, lon])

  const points = useMemo(() => {
    const byId = new Map((nearby ?? []).map((dock) => [dock.id, dock]))
    for (const dock of selected) {
      if (dock && !byId.has(dock.id)) byId.set(dock.id, dock)
    }
    return [...byId.values()]
  }, [nearby, selected])

  return { points, nearby: nearby ?? NO_POINTS, ready: nearby !== null }
}

/** Every mapped river pier, for the River boats default view. */
export const useRiverMapPiers = () => {
  const [piers, setPiers] = useState<ExplorerPoint[] | null>(null)
  useEffect(() => {
    let live = true
    void getBoardRiverPiersWithCoords().then((result) => {
      if (live) setPiers(result.ok ? result.piers : [])
    })
    return () => {
      live = false
    }
  }, [])
  return { piers: piers ?? [], ready: piers !== null }
}

/** Board bus stops with coordinates, for the Buses editor map. */
export const useBusMapPoints = (ids: readonly string[]) => {
  // Sorted: a new order is the same set of pins, so it reads nothing again.
  const key = [...ids].sort().join(",")
  const [read, setRead] = useState<{ key: string; points: ExplorerPoint[] }>({
    key: "",
    points: [],
  })
  useEffect(() => {
    if (!key) return
    let live = true
    void getBoardBusStopsWithCoords(key.split(",")).then((result) => {
      if (live) setRead({ key, points: result.ok ? result.stops : [] })
    })
    return () => {
      live = false
    }
  }, [key])
  // Pins already read stay drawn while a changed set loads.
  const points = useMemo(() => {
    const wanted = new Set(key.split(","))
    return read.points.filter((point) => wanted.has(point.id))
  }, [key, read])
  return { points, ready: !key || read.key === key }
}

/**
 * Bus stops around a place (you after "Near me", else the Board's place), with
 * each stop's day routes for the list; none without a place.
 */
export const useNearbyBusMapPoints = (
  near: { lat: number; lon: number } | undefined
) => {
  const lat = near?.lat
  const lon = near?.lon
  const [read, setRead] = useState<{
    key: string
    points: ExplorerPoint[]
    routes: ReadonlyMap<string, readonly string[]>
  }>({ key: "", points: [], routes: NO_ROUTES })
  const key = lat != null && lon != null ? `${lat},${lon}` : ""
  useEffect(() => {
    if (lat == null || lon == null) return
    let live = true
    void getNearbyBusStops(lat, lon).then((result) => {
      if (!live) return
      const stops = result.ok ? result.stops : []
      setRead({
        key: `${lat},${lon}`,
        points: stops.map(busStopToExplorerPoint),
        routes: new Map(stops.map((stop) => [stop.id, stop.lines ?? []])),
      })
    })
    return () => {
      live = false
    }
  }, [lat, lon])
  return key && read.key === key
    ? { points: read.points, routes: read.routes, ready: true }
    : { points: NO_POINTS, routes: NO_ROUTES, ready: !key }
}

const NO_POINTS: ExplorerPoint[] = []
const NO_ROUTES: ReadonlyMap<string, readonly string[]> = new Map()

/** The map's view once it has stopped moving for SETTLE_MS; only views the user moved to. */
export const useSettledUserView = () => {
  const [moving, setMoving] = useState<MapView>()
  const [settled, setSettled] = useState<MapView>()
  useEffect(() => {
    if (!moving) return
    const timer = window.setTimeout(() => setSettled(moving), SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [moving])
  // Programmatic moves (the first fit, results, Near me) load nothing: the user's pans and zooms do.
  const onViewChange = useCallback((view: MapView) => {
    if (view.byUser) setMoving(view)
  }, [])
  return { view: settled, onViewChange }
}

/** Bus stops per cell, read once from the bundled stop index and kept. */
const busCells = new Map<string, readonly StopRow[]>()

/**
 * Bus stops in the user's view, from the bundled stop index (loaded once, no
 * network per pan). From PIN_MIN_ZOOM up they are pins with their routes;
 * below it every stop in view is a small dot, as on the landing search map.
 */
export const useBusStopsInView = (view: MapView | undefined) => {
  const [kit, setKit] = useState<StopSearchKit | null>(null)
  const wanted = view != null
  useEffect(() => {
    if (!wanted || kit) return
    let live = true
    loadStopSearch().then(
      (loaded) => {
        if (live) setKit(loaded)
      },
      () => undefined
    )
    return () => {
      live = false
    }
  }, [wanted, kit])
  return useMemo(() => {
    if (!kit || !view) return NO_BUS_VIEW
    const frame = { center: view.center, bounds: view.bounds }
    if (view.zoom < PIN_MIN_ZOOM)
      return { ...NO_BUS_VIEW, dots: busStopDots(kit, frame) }
    const box = padView(view.bounds)
    const rows: StopRow[] = []
    for (const cell of cellsInView(box)) {
      let found = busCells.get(cell.key)
      if (!found) {
        found = kit
          .searchStops(kit.index, "", {
            near: { lat: cell.lat, lon: cell.lon },
            kinds: ["bus"],
            limit: BUS_CELL_SCAN,
          })
          .filter((row) => inBox(row, cell.box))
        busCells.set(cell.key, found)
      }
      for (const row of found) if (inBox(row, box)) rows.push(row)
    }
    return {
      points: rows.map((row) =>
        busStopToExplorerPoint({
          id: row.id,
          name: row.name,
          lat: row.lat,
          lon: row.lon,
          stopLetter: row.letter,
          towards: row.towards,
        })
      ),
      routes: new Map(rows.map((row) => [row.id, [...row.lines]])),
      dots: NO_DOTS,
    }
  }, [kit, view])
}

/** Enough index rows around a cell's centre to fill a busy central cell. */
const BUS_CELL_SCAN = 400
const NO_DOTS: [number, number][] = []
const NO_BUS_VIEW: {
  points: ExplorerPoint[]
  routes: ReadonlyMap<string, readonly string[]>
  dots: [number, number][]
} = { points: [], routes: new Map(), dots: NO_DOTS }

/** Docks per cell, each cell read once from TfL and kept for the session. */
const dockCells = new Map<string, readonly ExplorerPoint[]>()
const dockCellsLoading = new Set<string>()

/**
 * Cycle docks in the user's view, from LOAD_MIN_ZOOM up: the cells in view
 * that are not read yet are read (one TfL call each), and what is read stays.
 */
export const useCycleDocksInView = (view: MapView | undefined) => {
  const [version, setVersion] = useState(0)
  const box = view && view.zoom >= LOAD_MIN_ZOOM ? padView(view.bounds) : undefined
  const missingKey = box
    ? cellsInView(box)
        .filter((cell) => !dockCells.has(cell.key) && !dockCellsLoading.has(cell.key))
        .map((cell) => `${cell.key}@${cell.lat},${cell.lon}`)
        .join("|")
    : ""
  useEffect(() => {
    if (!missingKey) return
    for (const entry of missingKey.split("|")) {
      const [key, at] = entry.split("@") as [string, string]
      const [lat, lon] = at.split(",").map(Number) as [number, number]
      dockCellsLoading.add(key)
      void getCycleDocksAround(lat, lon, CELL_RADIUS_METERS).then((result) => {
        dockCellsLoading.delete(key)
        // A failed cell is tried again on the next pan.
        if (!result.ok) return
        dockCells.set(key, result.docks)
        setVersion((count) => count + 1)
      })
    }
  }, [missingKey])
  const boxKey = box ? `${box.west},${box.south},${box.east},${box.north}` : ""
  const points = useMemo(() => {
    if (!boxKey) return NO_POINTS
    const [west, south, east, north] = boxKey.split(",").map(Number) as [number, number, number, number]
    const shown = { west, south, east, north }
    const byId = new Map<string, ExplorerPoint>()
    for (const cell of cellsInView(shown))
      for (const dock of dockCells.get(cell.key) ?? [])
        if (inBox(dock, shown)) byId.set(dock.id, dock)
    return [...byId.values()]
    // `version` re-reads the cells once another one has landed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boxKey, version])
  return points
}
