"use client"

import { useEffect, useMemo, useState } from "react"
import { getBoardCycleDocks } from "@/lib/tfl/board-place-search-action"
import { formatBikePointId } from "@/lib/tfl/board-panels"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"
import { sharedRead } from "@/lib/tfl/shared-read"

const NO_IDS: readonly string[] = []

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

/** One read per set of missing docks, shared by every effect run, filling `known`. */
const readDocks = (missingKey: string) =>
  sharedRead(`cycle-docks:${missingKey}`, () => getBoardCycleDocks(missingKey.split(","))).then(
    (result) => {
      if (result.ok) for (const dock of result.docks) known.set(dock.id, dock)
      return result.ok
    },
    () => false
  )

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
  const [settled, setSettled] = useState({ key: "", failed: false })
  useEffect(() => {
    if (!missingKey) return
    let live = true
    void readDocks(missingKey).then((ok) => {
      if (!live) return
      setSettled({ key: missingKey, failed: !ok })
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
  const done = !missingKey || settled.key === missingKey
  return {
    docks,
    ready: done,
    /** TfL could not be reached for these docks, even on a second try. */
    failed: done && Boolean(missingKey) && settled.failed,
    /**
     * Docks TfL answered for and does not know (a removed dock, or a typo in an
     * old link). Empty until a read has landed, and when TfL could not be reached.
     */
    unknownIds:
      done && !settled.failed && settled.key === missingKey
        ? missingKey.split(",").filter((id) => id && !known.has(id))
        : NO_IDS,
  }
}
