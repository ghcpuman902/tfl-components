"use client"

import { useEffect, useMemo, useState, useSyncExternalStore } from "react"
import {
  loadNetworkSegments,
  statusNetworkRouteLines,
  type NetworkSegment,
} from "@/lib/tfl/status-network-map"

const subscribeDark = (onChange: () => void) => {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  })
  return () => observer.disconnect()
}
export const useDocumentDark = () =>
  useSyncExternalStore(
    subscribeDark,
    () => document.documentElement.classList.contains("dark"),
    () => false
  )

export const useNetworkSegments = () => {
  const [segments, setSegments] = useState<readonly NetworkSegment[]>([])
  useEffect(() => {
    let live = true
    loadNetworkSegments()
      .then((loaded) => {
        if (live) setSegments(loaded)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  return segments
}

/**
 * The map's lines, rebuilt only when the board's lines (as an id list), the
 * hovered line or the theme change, so the map does not reload its data on
 * every render (typing in the field re-renders the editor).
 */
export const useStatusRouteLines = (
  segments: readonly NetworkSegment[],
  onKey: string,
  hoveredId: string | null,
  dark: boolean
) =>
  useMemo(
    () =>
      statusNetworkRouteLines(
        segments,
        new Set(onKey ? onKey.split(",") : []),
        hoveredId,
        dark
      ),
    [segments, onKey, hoveredId, dark]
  )
