"use client"

import { useCallback, useMemo, useSyncExternalStore } from "react"
import {
  defaultLandingSelection,
  isDefaultLandingSelection,
  landingHashFromSelection,
  selectionFromLandingHash,
} from "@/lib/landing/landing-board-url"
import { hasLandingSpaceHash } from "@/lib/landing/space-hash"
import type { ExplorerTubeRailPoint } from "@/lib/tfl/explorer/common"
import type { PlaceHit } from "@/lib/tfl/homepage-live/search"

const listeners = new Set<() => void>()

const subscribeToLandingHash = (onStoreChange: () => void) => {
  listeners.add(onStoreChange)
  window.addEventListener("hashchange", onStoreChange)
  window.addEventListener("popstate", onStoreChange)
  return () => {
    listeners.delete(onStoreChange)
    window.removeEventListener("hashchange", onStoreChange)
    window.removeEventListener("popstate", onStoreChange)
  }
}

const getLandingHash = () => window.location.hash
const getServerLandingHash = () => ""
const subscribeNoop = () => () => undefined
const getClientReady = () => true
const getServerReady = () => false

const notifyLandingHash = () => {
  for (const listener of listeners) listener()
}

/**
 * Write the Board-format hash. `push` is for a picked stop so Back returns
 * to the previous one; `replace` is for normalising the current entry, as
 * the Board does with replaceState.
 */
const writeLandingHash = (nextHash: string, mode: "push" | "replace") => {
  if (window.location.hash === nextHash) return
  const url = `${window.location.pathname}${window.location.search}${nextHash}`
  if (mode === "push") window.history.pushState(window.history.state, "", url)
  else window.history.replaceState(window.history.state, "", url)
  notifyLandingHash()
}

export const useLandingBoardUrl = ({
  stations,
  defaultStationId,
}: {
  stations: readonly ExplorerTubeRailPoint[]
  defaultStationId: string
}): { selection: PlaceHit; select: (hit: PlaceHit) => void } => {
  const hash = useSyncExternalStore(
    subscribeToLandingHash,
    getLandingHash,
    getServerLandingHash
  )
  const ready = useSyncExternalStore(
    subscribeNoop,
    getClientReady,
    getServerReady
  )

  const defaultHit = useMemo(
    () => defaultLandingSelection(stations, defaultStationId),
    [stations, defaultStationId]
  )

  const selection = useMemo(() => {
    if (!ready) return defaultHit
    return (
      selectionFromLandingHash(hash, stations, defaultStationId) ?? defaultHit
    )
  }, [defaultHit, defaultStationId, hash, ready, stations])

  const select = useCallback(
    (hit: PlaceHit) => {
      if (
        hasLandingSpaceHash(window.location.hash) &&
        isDefaultLandingSelection(hit, defaultStationId)
      ) {
        return
      }
      const next = landingHashFromSelection(hit, defaultStationId)
      writeLandingHash(next, "push")
    },
    [defaultStationId]
  )

  return { selection, select }
}
