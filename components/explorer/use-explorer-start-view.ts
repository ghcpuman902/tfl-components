"use client"

import { useEffect, useState } from "react"
import { parseBusStopIds } from "@/lib/tfl/board-bus-stops"
import { readInstalledBoardConfig } from "@/lib/tfl/board-installed-storage"
import type { BoardConfig } from "@/lib/tfl/board-url-state"
import {
  resolveExplorerStartView,
  type StartView,
  type StartViewPoint,
} from "@/lib/tfl/explorer-start-view"

export type StartViewDomain = "tube-rail" | "river" | "bus" | "cycle"

const splitIds = (raw: string | undefined) =>
  (raw ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean)

/** The ids the saved Board holds for this kind of point, most important first. */
export const boardIdsFor = (
  domain: StartViewDomain,
  config: BoardConfig | null
): string[] => {
  if (!config) return []
  switch (domain) {
    case "tube-rail":
      return config.stop ? [config.stop] : []
    case "river":
      return splitIds(config.river.stop)
    case "bus":
      return parseBusStopIds(config.bus.stop)
    case "cycle":
      return [...(config.cycle.docks ?? [])]
  }
}

/**
 * Where the user is, only when they have already allowed location for this
 * site. Never asks: a prompt here would come out of nowhere.
 */
export const readGrantedLocation = async (
  timeoutMs = 1500
): Promise<{ lat: number; lon: number } | null> => {
  if (typeof navigator === "undefined") return null
  if (!navigator.geolocation || !navigator.permissions?.query) return null
  try {
    const status = await navigator.permissions.query({ name: "geolocation" })
    if (status.state !== "granted") return null
  } catch {
    return null
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          lat: position.coords.latitude,
          lon: position.coords.longitude,
        }),
      () => resolve(null),
      { timeout: timeoutMs, maximumAge: 10 * 60_000 }
    )
  })
}

type Options = {
  domain: StartViewDomain
  points: readonly StartViewPoint[]
  /** A point the user picked (a link or a click), not a default row. */
  chosenId?: string | null
  fallback: StartView
  zoom?: number
}

/**
 * The opening view of an Explorer map: the saved Board's point, else the
 * nearest to an already-allowed location, else the chosen point, else the
 * fallback. `undefined` for the moment it takes to read the permission; the
 * caller holds the map's own skeleton until then, so nothing shifts.
 * `fromFallback` is true when none of the sources applied.
 */
export const useExplorerStartView = ({
  domain,
  points,
  chosenId,
  fallback,
  zoom,
}: Options): { view: StartView | undefined; fromFallback: boolean } => {
  const [view, setView] = useState<StartView>()
  useEffect(() => {
    let live = true
    void readGrantedLocation().then((grantedLocation) => {
      if (!live) return
      setView(
        resolveExplorerStartView({
          points,
          boardIds: boardIdsFor(domain, readInstalledBoardConfig()),
          grantedLocation,
          chosenId,
          fallback,
          zoom,
        })
      )
    })
    return () => {
      live = false
    }
    // Decided once, when the map first opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return { view, fromFallback: view === fallback }
}
