"use client"

import { useEffect, useMemo, useState } from "react"
import { getBoardApi } from "@/lib/tfl/board-api-client"
import { dockEBikeMapFromResult } from "@/lib/tfl/board-dock-ebikes"
import type { CycleHireDockEBikeMap } from "@/lib/tfl/cycle-hire-ebike-picks"
import type { CycleHireDock } from "@/lib/tfl/cycle-hire-types"
import { getDockCounts } from "@/components/tfl/cycle-hire/cycle-hire-dock-marker"

/** The server caches each dock for 60 s, so polling faster gains nothing. */
export const DOCK_EBIKES_POLL_MS = 60_000

const EMPTY: CycleHireDockEBikeMap = {}

export type BoardDockEBikesState = {
  data: CycleHireDockEBikeMap | undefined
  /** True while the first fetch for the current docks is in flight. */
  loading: boolean
}

/**
 * E-bike numbers and range for the Board's docks that report e-bikes, from
 * /api/board/v1/dock-ebikes. Returns data: undefined when off; while loading
 * it reports loading: true so docks with e-bikes reserve their line height
 * without layout shift; once settled on error or counts-only, loading becomes
 * false so empty lines collapse.
 */
export const useBoardDockEBikes = ({
  docks,
  enabled,
}: {
  docks: readonly CycleHireDock[]
  enabled: boolean
}): BoardDockEBikesState => {
  const ids = useMemo(
    () =>
      enabled
        ? docks
            .filter((dock) => getDockCounts(dock).eBikes > 0)
            .map((dock) => dock.id)
            .sort()
            .join(",")
        : "",
    [docks, enabled]
  )
  const [result, setResult] = useState<{
    ids: string
    data: CycleHireDockEBikeMap
  }>({ ids: "", data: EMPTY })

  useEffect(() => {
    if (!ids) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const poll = async () => {
      if (document.visibilityState === "hidden") {
        timer = setTimeout(poll, DOCK_EBIKES_POLL_MS)
        return
      }
      const data = await getBoardApi("dock-ebikes", { ids })
        .then(dockEBikeMapFromResult)
        .catch(() => EMPTY)
      if (cancelled) return
      setResult({ ids, data })
      timer = setTimeout(poll, DOCK_EBIKES_POLL_MS)
    }

    void poll()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [ids])

  if (!enabled) return { data: undefined, loading: false }
  if (!ids) return { data: EMPTY, loading: false }
  return {
    data: result.ids === ids ? result.data : EMPTY,
    loading: result.ids !== ids,
  }
}
