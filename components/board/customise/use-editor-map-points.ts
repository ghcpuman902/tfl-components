"use client"

import { useEffect, useMemo, useState } from "react"
import {
  getBoardBusStopsWithCoords,
  getBoardRiverPiersWithCoords,
  searchBoardCycleDocks,
} from "@/lib/tfl/board-place-search-action"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"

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

  return { points, ready: nearby !== null }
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
  const key = ids.join(",")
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
  return {
    points: key ? (read.key === key ? read.points : []) : [],
    ready: !key || read.key === key,
  }
}
