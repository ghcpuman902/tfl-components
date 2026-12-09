"use client"

import { useCallback, useMemo, useState } from "react"
import { TfLPointPicker } from "@/components/explorer/tfl-point-picker"
import {
  ExplorerPointMapLazy,
  MapSkeleton,
} from "@/components/explorer/explorer-point-map-lazy"
import { useExplorerStartView } from "@/components/explorer/use-explorer-start-view"
import { readExplorerQueryParam } from "@/components/explorer/use-explorer-chrome"
import { getGeolocation } from "@/hooks/use-explorer-keyed-query"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"
import type { ExplorerView } from "@/lib/tfl/explorer-url-state"
import {
  RIVER_EDITOR_OPEN_BOUNDS,
  RIVER_EDITOR_OPEN_PADDING,
  RIVER_EDITOR_OPEN_VIEW,
  RIVER_SERVICES_HEX,
} from "@/lib/tfl/customise-editor-map"
import {
  buildRiverRouteLines,
  riverPierLabelRanks,
} from "@/lib/tfl/river-route-map"
import {
  filterExplorerRiverPoints,
  nearbyExplorerRiverPoints,
} from "@/lib/tfl/explorer-river-search"

/** A pier's own view: far enough out for the routes and the piers near it. */
const RIVER_PIER_OPEN_ZOOM = 13

type RiverPointFinderProps = {
  selectedId?: string | null
  /** A pier picked by link or click; the default first row is not one. */
  chosenId?: string | null
  onSelect: (point: ExplorerPoint) => void
  view: ExplorerView
  onViewChange: (view: ExplorerView) => void
  initialQuery?: string
  /** Full cached catalogue — filtered locally as you type. */
  initialPoints?: readonly ExplorerPoint[]
  emptyMessage?: string
}

export const RiverPointFinder = ({
  selectedId,
  chosenId,
  onSelect,
  view,
  onViewChange,
  initialQuery = "",
  initialPoints = [],
  emptyMessage = "No matching piers.",
}: RiverPointFinderProps) => {
  const [query, setQuery] = useState(
    () => initialQuery || readExplorerQueryParam()
  )
  const [nearbyPoints, setNearbyPoints] = useState<ExplorerPoint[] | null>(null)
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The river's service routes and pier marks, as in Customise.
  const routeLines = useMemo(
    () => buildRiverRouteLines(initialPoints),
    [initialPoints]
  )
  const pierRanks = useMemo(
    () => riverPierLabelRanks(initialPoints),
    [initialPoints]
  )
  // The saved Board's pier, else the nearest to a location already allowed, else
  // a chosen pier, each with the river's routes around it. With none, the whole
  // central river.
  const { view: openAt, fromFallback } = useExplorerStartView({
    domain: "river",
    points: initialPoints,
    chosenId,
    fallback: RIVER_EDITOR_OPEN_VIEW,
    zoom: RIVER_PIER_OPEN_ZOOM,
  })
  const pierLabelRank = useCallback(
    (point: ExplorerPoint) => pierRanks.get(point.id),
    [pierRanks]
  )

  const points = useMemo(() => {
    if (nearbyPoints !== null) return nearbyPoints
    return filterExplorerRiverPoints(initialPoints, query)
  }, [nearbyPoints, initialPoints, query])

  const handleSearchValueChange = (next: string) => {
    setQuery(next)
    if (nearbyPoints !== null) {
      setNearbyPoints(null)
      setError(null)
    }
  }

  const handleLocate = async () => {
    setLocating(true)
    setError(null)
    try {
      const origin = await getGeolocation()
      const nearby = nearbyExplorerRiverPoints(initialPoints, origin)
      if (nearby.length === 0) {
        setNearbyPoints(null)
        setError("No piers nearby.")
        return
      }
      setNearbyPoints(nearby)
      onSelect(nearby[0]!)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read location.")
    } finally {
      setLocating(false)
    }
  }

  return (
    <TfLPointPicker
      points={points}
      selectedId={selectedId}
      onSelect={onSelect}
      onLocate={handleLocate}
      loading={locating}
      error={error}
      emptyMessage={emptyMessage}
      view={view}
      onViewChange={onViewChange}
      searchPlaceholder="Search river bus piers"
      searchValue={query}
      onSearchValueChange={handleSearchValueChange}
      renderMap={(props) =>
        openAt ? (
          <ExplorerPointMapLazy
            {...props}
            // A pick never moves the camera.
            initialView={openAt}
            fitBounds={fromFallback ? RIVER_EDITOR_OPEN_BOUNDS : undefined}
            fitPadding={RIVER_EDITOR_OPEN_PADDING}
            followSelected={false}
            stationCircleFill={RIVER_SERVICES_HEX}
            routeLines={routeLines}
            pointLabelRank={pierLabelRank}
          />
        ) : (
          <MapSkeleton />
        )
      }
    />
  )
}
