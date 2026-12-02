"use client"

import { useEffect, useMemo, useState } from "react"
import { getBoardCycleDocks } from "@/lib/tfl/board-place-search-action"
import { formatBikePointId } from "@/lib/tfl/board-panels"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"

/** Docks known on this page, by id: seeded from what is on screen, then filled from TfL. */
const known = new Map<string, ExplorerPoint>()
const hasCounts = (dock: ExplorerPoint) => dock.bikes != null || dock.spaces != null

/**
 * A dock the user is adding, from the data already on screen (a search row, a
 * nearby row or a pin card): its row draws at once. Counts the search lacks
 * still load, in their reserved line.
 */
export const seedCycleDock = (dock: ExplorerPoint) => {
  const id = formatBikePointId(dock.id)
  const had = known.get(id)
  if (!had || (!hasCounts(had) && hasCounts(dock))) known.set(id, { ...dock, id })
}

/** Name and counts of each dock on the board; only docks not known yet (or without counts) are read. */
export const useCycleDocks = (ids: readonly string[]) => {
  const key = ids.map((id) => formatBikePointId(id)).join(",")
  const [version, setVersion] = useState(0)
  const missingKey = key
    ? key
        .split(",")
        .filter((id) => {
          const dock = known.get(id)
          return !dock || !hasCounts(dock)
        })
        .join(",")
    : ""
  const [settledKey, setSettledKey] = useState("")
  useEffect(() => {
    if (!missingKey) return
    let live = true
    void getBoardCycleDocks(missingKey.split(",")).then((result) => {
      if (result.ok) for (const dock of result.docks) known.set(dock.id, dock)
      if (!live) return
      setSettledKey(missingKey)
      setVersion((count) => count + 1)
    })
    return () => {
      live = false
    }
  }, [missingKey])
  // Stable between renders, so a hover does not redraw the map's pins.
  const docks = useMemo(
    () => (key ? key.split(",").map((id) => known.get(id)) : []),
    // `version` re-reads the cache once a read has landed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, version]
  )
  return {
    docks,
    ready: !missingKey || settledKey === missingKey,
  }
}
