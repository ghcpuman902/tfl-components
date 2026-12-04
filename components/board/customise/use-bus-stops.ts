"use client"

import { writeStoredBusStop } from "@/lib/tfl/board-bus-stop-storage"
import { tidyDisplayName } from "@/lib/tfl/display-name"
import { useEffect, useMemo, useState } from "react"
import {
  getBoardBusStopRoutes,
  getBoardPlaceLabel,
} from "@/lib/tfl/board-place-search-action"

export type BusStopInfo = {
  id: string
  name: string
  letter?: string
  /** "towards …" */
  context?: string
  routes: readonly string[]
  routesKnown?: boolean
  /** TfL has no such stop (a removed or mistyped id in an old link). */
  unknown?: boolean
}

const cache = new Map<string, Promise<BusStopInfo>>()
/** Stops shown immediately from a search hit or map pin while the lookup runs. */
const seeded = new Map<string, BusStopInfo>()

/**
 * A stop the user is adding, from the data already on screen (its search hit,
 * nearby row or pin card): its row draws on the next frame while the full
 * stop-point details load.
 */
export const seedBusStop = (raw: BusStopInfo) => {
  if (!raw.name) return
  // One tidy name everywhere: TfL's 40-character cut never reaches the screen.
  const info = { ...raw, name: tidyDisplayName(raw.name) }
  seeded.set(info.id, info)
}

export const readBusStop = (id: string): Promise<BusStopInfo> => {
  const hit = cache.get(id)
  if (hit) return hit
  const read = Promise.all([
    getBoardPlaceLabel("bus", id),
    getBoardBusStopRoutes(id),
  ]).then(([label, routes]) => {
    if (label.ok && routes.ok) writeStoredBusStop(id, { name: tidyDisplayName(label.place.name), letter: label.place.stopLetter, groupCount: routes.routes.length })
    return ({
    id,
    unknown: !label.ok && label.unknown === true ? true : undefined,
    name: label.ok ? tidyDisplayName(label.place.name) : id,
    letter: label.ok ? label.place.stopLetter : undefined,
    context: label.ok ? label.place.context : undefined,
    routes: routes.ok ? routes.routes : [],
    routesKnown: routes.ok,
  })
  })
  // A failed read is tried again next time.
  read.catch(() => cache.delete(id))
  cache.set(id, read)
  return read
}

/** Name, letter, direction and routes of each stop, once per id per visit. */
export const useBusStops = (ids: readonly string[]) => {
  const [known, setKnown] = useState<ReadonlyMap<string, BusStopInfo>>(
    () => new Map()
  )
  const key = ids.join(",")
  useEffect(() => {
    let cancelled = false
    for (const id of key ? key.split(",") : []) {
      void readBusStop(id)
        .then((info) => {
          if (cancelled) return
          setKnown((current) =>
            current.get(id) === info ? current : new Map(current).set(id, info)
          )
        })
        .catch(() => undefined)
    }
    return () => {
      cancelled = true
    }
  }, [key])
  const stops = useMemo(
    () => (key ? key.split(",") : []).map((id) => known.get(id) ?? seeded.get(id)),
    [key, known]
  )
  return {
    stops,
    known,
    ready: stops.every(Boolean),
    /** Routes at any of the stops, in board order (9 before 18 before 205). */
    routes: [...new Set(stops.flatMap((stop) => stop?.routes ?? []))].sort(
      (a, b) => a.localeCompare(b, "en", { numeric: true })
    ),
  }
}

/** Stops grouped under their shared name, letters in list order. */
export const stopsByName = (stops: readonly (BusStopInfo | undefined)[]) => {
  const groups: { name: string; letters: string[] }[] = []
  for (const stop of stops) {
    if (!stop) continue
    const group = groups.find((item) => item.name === stop.name)
    if (group) {
      if (stop.letter) group.letters.push(stop.letter)
    } else {
      groups.push({
        name: stop.name,
        letters: stop.letter ? [stop.letter] : [],
      })
    }
  }
  return groups
}
