"use client"

import { useCallback, useLayoutEffect, useState, useSyncExternalStore } from "react"
import {
  keepStopName,
  linkStopIds,
  stopNameOf,
  subscribeSearchNames,
  type KeptStopName,
} from "@/components/board/customise/search-name-store"
import type { StationLabelFormatResult } from "@/lib/tfl/station-typography"

const none = () => undefined

/**
 * One stop's painted name across every view (search, nearby, chosen rows, the
 * part summaries). `kept` is a name another view already painted: show it.
 * Otherwise fit the name yourself and hand the result to `keep`; the first
 * view to paint a stop decides its name for the session.
 */
export const useKeptStopName = (ids: readonly (string | undefined)[] | undefined) => {
  const [owner] = useState(() => Symbol("stop-name"))
  const key = (ids ?? []).filter((id): id is string => Boolean(id)).join("|")
  const read = useCallback(
    (): KeptStopName | undefined => (key ? stopNameOf(key.split("|")) : undefined),
    [key]
  )
  // Before paint, so a name kept under a sibling id (hub or station) shows from the first frame.
  useLayoutEffect(() => {
    if (key) linkStopIds(key.split("|"))
  }, [key])
  const stored = useSyncExternalStore(subscribeSearchNames, read, none)
  const keep = useCallback(
    (name: string, result: StationLabelFormatResult) => {
      if (key) keepStopName(key.split("|"), { name, lines: result.lines }, owner)
    },
    [key, owner]
  )
  // This view chose it: it keeps its own fitted lines (the same text).
  const kept = stored && stored.owner !== owner ? stored : undefined
  return { kept, keep, hasId: key !== "" }
}
