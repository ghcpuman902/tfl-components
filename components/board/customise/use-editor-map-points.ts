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
import { busStopDots } from "@/lib/tfl/homepage-live/search-frame"
import { sharedRead } from "@/lib/tfl/shared-read"
import { loadStopSearch } from "@/lib/tfl/stop-index"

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
    const origin = lat != null && lon != null ? { lat, lon } : undefined
    void sharedRead(`nearby-docks:${lat},${lon}`, () =>
      searchBoardCycleDocks("", origin)
    ).then(
      (result) => {
        if (live) setNearby(result.ok ? result.docks : [])
      },
      () => {
        if (live) setNearby([])
      }
    )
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
export const useRiverMapPiers = (enabled = true) => {
  const [piers, setPiers] = useState<ExplorerPoint[] | null>(null)
  useEffect(() => {
    if (!enabled) return
    let live = true
    void sharedRead("river-piers", getBoardRiverPiersWithCoords).then(
      (result) => {
        if (live) setPiers(result.ok ? result.piers : [])
      },
      () => {
        if (live) setPiers([])
      }
    )
    return () => {
      live = false
    }
  }, [enabled])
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
    void sharedRead(`bus-map:${key}`, () =>
      getBoardBusStopsWithCoords(key.split(","))
    ).then(
      (result) => {
        if (live) setRead({ key, points: result.ok ? result.stops : [] })
      },
      () => {
        if (live) setRead({ key, points: [] })
      }
    )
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
    void sharedRead(`nearby-bus:${lat},${lon}`, () =>
      getNearbyBusStops(lat, lon)
    ).then(
      (result) => {
        if (!live) return
        const stops = result.ok ? result.stops : []
        setRead({
          key: `${lat},${lon}`,
          points: stops.map(busStopToExplorerPoint),
          routes: new Map(stops.map((stop) => [stop.id, stop.lines ?? []])),
        })
      },
      () => {
        if (live)
          setRead({ key: `${lat},${lon}`, points: [], routes: NO_ROUTES })
      }
    )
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

/**
 * The map's view once it has stopped moving for SETTLE_MS; only views the user
 * moved to, unless `everyView` (Explorer loads stops for its opening view too).
 */
export const useSettledUserView = (everyView = false) => {
  const [moving, setMoving] = useState<MapView>()
  const [settled, setSettled] = useState<MapView>()
  useEffect(() => {
    if (!moving) return
    const timer = window.setTimeout(() => setSettled(moving), SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [moving])
  // Programmatic moves (the first fit, results, Near me) load nothing: the user's pans and zooms do.
  const onViewChange = useCallback(
    (view: MapView) => {
      if (view.byUser || everyView) setMoving(view)
    },
    [everyView]
  )
  return { view: settled, onViewChange }
}

/** All of London: every bus stop in the bundled index is a dot, drawn at once like stations and piers. */
const LONDON_FRAME = {
  center: { lat: 51.5074, lon: -0.1278 },
  bounds: { west: -0.6, south: 51.25, east: 0.4, north: 51.75 },
}

/**
 * Every bus stop as a small dot, from the bundled stop index the landing
 * search already caches (loaded once, no request per pan). Read once.
 */
export const useAllBusStopDots = () => {
  const [dots, setDots] = useState<[number, number][]>(NO_DOTS)
  useEffect(() => {
    let live = true
    loadStopSearch().then(
      (kit) => {
        if (live) setDots(busStopDots(kit, LONDON_FRAME))
      },
      () => undefined
    )
    return () => {
      live = false
    }
  }, [])
  return dots
}

const NO_DOTS: [number, number][] = []

/** From this zoom in, every bus stop in view is a lettered pin you can tap; further out they stay dots. */
export const BUS_PINS_MIN_ZOOM = 16
/** A crowded view never draws more pins than this; the nearest the centre win. */
const BUS_PINS_CAP = 60

/**
 * The bus stops inside the user's settled view once it is zoomed in past
 * BUS_PINS_MIN_ZOOM, read from the bundled stop index (no request per pan).
 */
export const useBusStopsInView = (view: MapView | undefined) => {
  const [kit, setKit] = useState<Awaited<ReturnType<typeof loadStopSearch>>>()
  const zoomedIn = view != null && view.zoom >= BUS_PINS_MIN_ZOOM
  useEffect(() => {
    if (!zoomedIn || kit) return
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
  }, [zoomedIn, kit])
  return useMemo(() => {
    if (!view || !zoomedIn || !kit)
      return { points: NO_POINTS, routes: NO_ROUTES }
    // A margin round the view, so a stop at the edge (or panned in a little) is already a pin, not a dot.
    const { west, south, east, north } = padView(view.bounds)
    const rows = kit
      .searchStops(kit.index, "", {
        near: view.center,
        kinds: ["bus"],
        limit: BUS_PINS_CAP * 3,
      })
      .filter(
        (row) =>
          row.lat != null &&
          row.lon != null &&
          row.lat >= south &&
          row.lat <= north &&
          row.lon >= west &&
          row.lon <= east
      )
      .slice(0, BUS_PINS_CAP)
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
      routes: new Map(rows.map((row) => [row.id, row.lines] as const)),
    }
  }, [view, zoomedIn, kit])
}

/** Docks per cell, each cell read once from TfL and kept for the session. */
const dockCells = new Map<string, readonly ExplorerPoint[]>()
const dockCellsLoading = new Set<string>()

/**
 * Cycle docks in the user's view (below LOAD_MIN_ZOOM only the centre's cell): the cells in view
 * that are not read yet are read (one TfL call each), and what is read stays.
 */
export const useCycleDocksInView = (view: MapView | undefined) => {
  const [version, setVersion] = useState(0)
  // Zoomed out: one capped circle (the centre's cell), so a wide view never floods TfL.
  const box = view
    ? view.zoom >= LOAD_MIN_ZOOM
      ? padView(view.bounds)
      : cellsInView(view.bounds, 1)[0]?.box
    : undefined
  const missingKey = box
    ? cellsInView(box)
        .filter(
          (cell) => !dockCells.has(cell.key) && !dockCellsLoading.has(cell.key)
        )
        .map((cell) => `${cell.key}@${cell.lat},${cell.lon}`)
        .join("|")
    : ""
  useEffect(() => {
    if (!missingKey) return
    for (const entry of missingKey.split("|")) {
      const [key, at] = entry.split("@") as [string, string]
      const [lat, lon] = at.split(",").map(Number) as [number, number]
      dockCellsLoading.add(key)
      void sharedRead(`dock-cell:${key}`, () =>
        getCycleDocksAround(lat, lon, CELL_RADIUS_METERS)
      ).then(
        (result) => {
          dockCellsLoading.delete(key)
          // A failed cell is tried again on the next pan.
          if (!result.ok) return
          dockCells.set(key, result.docks)
          setVersion((count) => count + 1)
        },
        () => dockCellsLoading.delete(key)
      )
    }
  }, [missingKey])
  const boxKey = box ? `${box.west},${box.south},${box.east},${box.north}` : ""
  const points = useMemo(() => {
    if (!boxKey) return NO_POINTS
    const [west, south, east, north] = boxKey.split(",").map(Number) as [
      number,
      number,
      number,
      number,
    ]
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
