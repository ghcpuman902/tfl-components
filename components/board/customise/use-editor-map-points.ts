"use client"

import { useEffect, useMemo, useState } from "react"
import {
  getBoardBusStopsWithCoords,
  getBoardRiverPiersWithCoords,
  searchBoardCycleDocks,
} from "@/lib/tfl/board-place-search-action"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"
import { getNearbyBusStops } from "@/lib/tfl/actions"
import { busStopToExplorerPoint } from "@/lib/tfl/customise-editor-map"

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
