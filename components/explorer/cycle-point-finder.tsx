"use client"

import { useEffect, useMemo, useState } from "react"
import { TfLPointPicker } from "@/components/explorer/tfl-point-picker"
import {
  ExplorerPointMapLazy,
  MapSkeleton,
} from "@/components/explorer/explorer-point-map-lazy"
import { useExplorerStartView } from "@/components/explorer/use-explorer-start-view"
import { readExplorerQueryParam } from "@/components/explorer/use-explorer-chrome"
import {
  getGeolocation,
  useExplorerKeyedQuery,
} from "@/hooks/use-explorer-keyed-query"
import {
  normaliseBikePoint,
  type ExplorerPoint,
} from "@/lib/tfl/explorer-point-normalise"
import type { ExplorerView } from "@/lib/tfl/explorer-url-state"
import {
  MAP_SEARCH_RADIUS_METERS,
  MAP_SELECTED_ZOOM,
  truncateLatLon,
} from "@/lib/tfl/geo"
import {
  useCycleDocksInView,
  useSettledUserView,
} from "@/components/board/customise/use-editor-map-points"
import { lngLatBoundsOfPoints } from "@/lib/tfl/customise-editor-map"
import { CENTRAL_LONDON_STOPS_VIEW } from "@/lib/tfl/explorer-start-view"

type CyclePointFinderProps = {
  selectedId?: string | null
  /** A dock picked by link or click; the default first row is not one. */
  chosenId?: string | null
  onSelect: (point: ExplorerPoint, query?: string) => void
  view: ExplorerView
  onViewChange: (view: ExplorerView) => void
  initialQuery?: string
  /** Featured cached docks — shown until Search / Locate replaces them. */
  initialPoints?: readonly ExplorerPoint[]
  emptyMessage?: string
  /** Select the first hit after Search / Locate. Default true. */
  autoSelectFirst?: boolean
  /** Docks already on the board — list shows as added. */
  addedIds?: readonly string[]
  addable?: boolean
}

export const CyclePointFinder = ({
  selectedId,
  chosenId,
  onSelect,
  view,
  onViewChange,
  initialQuery = "",
  initialPoints = [],
  emptyMessage = "No matching docks.",
  autoSelectFirst = true,
  addedIds,
  addable = false,
}: CyclePointFinderProps) => {
  const { loading, error, setError, runKeyed } = useExplorerKeyedQuery()
  const [points, setPoints] = useState<ExplorerPoint[]>(() => [
    ...initialPoints,
  ])
  const [query, setQuery] = useState(
    () => initialQuery || readExplorerQueryParam()
  )
  const [fitSearchKey, setFitSearchKey] = useState(0)
  const [searchOrigin, setSearchOrigin] = useState<{
    lat: number
    lon: number
  } | null>(null)
  // The docks in the settled view load per view, as in Customise (cached
  // cells, no key); a result or Near me frames its docks once.
  const { view: settledView, onViewChange: onMapView } =
    useSettledUserView(true)
  const inView = useCycleDocksInView(settledView)
  const mapPoints = useMemo(() => {
    const ids = new Set(points.map((point) => point.id))
    const extra = inView.filter((point) => !ids.has(point.id))
    return extra.length > 0 ? [...points, ...extra] : points
  }, [points, inView])
  const [resultFit, setResultFit] = useState<{
    box: { west: number; east: number; south: number; north: number }
    key: number
  }>()
  const frameResults = (found: readonly ExplorerPoint[]) => {
    const box = lngLatBoundsOfPoints(found)
    if (box) setResultFit((last) => ({ box, key: (last?.key ?? 0) + 1 }))
  }
  // As the bus map: the saved Board's dock, else the nearest to a location
  // already allowed, else a chosen dock, else the first listed dock.
  const [fallbackView] = useState(() => {
    const first =
      initialPoints.find((point) => point.id === selectedId) ?? initialPoints[0]
    return first?.lat != null && first.lon != null
      ? { lat: first.lat, lon: first.lon, zoom: MAP_SELECTED_ZOOM }
      : CENTRAL_LONDON_STOPS_VIEW
  })
  const { view: openAt } = useExplorerStartView({
    domain: "cycle",
    points: initialPoints,
    chosenId,
    fallback: fallbackView,
  })

  const searchDocks = async (trimmed: string, preferId?: string | null) => {
    const result = await runKeyed(async (client) => {
      const searchResults = await client.bikePoint.search({ query: trimmed })
      return searchResults
        .map((dock) => normaliseBikePoint(dock))
        .filter((point): point is ExplorerPoint => point !== null)
        .slice(0, 25)
    })

    if (!result.ok) return false

    setPoints(result.data)
    frameResults(result.data)
    const match = preferId
      ? result.data.find((point) => point.id === preferId)
      : undefined
    const next = match ?? result.data[0]
    if (autoSelectFirst && next) onSelect(next, trimmed)
    return true
  }

  const handleSearchSubmit = async (
    nextQuery: string,
    preferId?: string | null
  ) => {
    const trimmed = nextQuery.trim()
    if (trimmed.length < 2) {
      setError("Enter at least 2 characters to search.")
      return false
    }
    return searchDocks(trimmed, preferId)
  }

  useEffect(() => {
    const q = (initialQuery || readExplorerQueryParam()).trim()
    if (q.length < 2) return
    // Start after the effect returns: the search sets loading state.
    const timer = window.setTimeout(() => {
      void searchDocks(q, selectedId)
    }, 0)
    return () => window.clearTimeout(timer)
    // Restore API results after a remount / shared URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount only
  }, [])

  const handleLocate = async () => {
    try {
      const coords = await getGeolocation()
      const { lat, lon } = truncateLatLon(coords.lat, coords.lon)
      const result = await runKeyed(async (client) => {
        const nearby = await client.bikePoint.getByRadius({
          lat,
          lon,
          radius: MAP_SEARCH_RADIUS_METERS,
        })
        return nearby.places
          .map((dock) => normaliseBikePoint(dock))
          .filter((point): point is ExplorerPoint => point !== null)
          .slice(0, 25)
      })

      if (result.ok) {
        setPoints(result.data)
        frameResults(result.data)
        if (autoSelectFirst && result.data[0]) onSelect(result.data[0], query)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read location.")
    }
  }

  const handleSearchHere = async (center: {
    lat: number
    lon: number
  }): Promise<boolean> => {
    const { lat, lon } = truncateLatLon(center.lat, center.lon)
    const result = await runKeyed(async (client) => {
      const nearby = await client.bikePoint.getByRadius({
        lat,
        lon,
        radius: MAP_SEARCH_RADIUS_METERS,
      })
      return nearby.places
        .map((dock) => normaliseBikePoint(dock))
        .filter((point): point is ExplorerPoint => point !== null)
        .slice(0, 25)
    })

    // A key prompt (gated) or a superseded call has run; only a real error offers it again.
    if (!result.ok) return result.gated === true || result.stale === true
    setPoints(result.data)
    setSearchOrigin({ lat, lon })
    setFitSearchKey((key) => key + 1)
    if (autoSelectFirst && result.data[0]) onSelect(result.data[0], query)
    else if (!result.data[0]) setError("No docks in this area.")
    return true
  }

  return (
    <TfLPointPicker
      points={points}
      selectedId={selectedId}
      onSelect={onSelect}
      onSearchSubmit={handleSearchSubmit}
      onLocate={handleLocate}
      loading={loading}
      error={error}
      emptyMessage={emptyMessage}
      view={view}
      onViewChange={onViewChange}
      searchPlaceholder="Search cycle hire docks"
      searchValue={query}
      onSearchValueChange={setQuery}
      addedIds={addedIds}
      addable={addable}
      renderMap={(props) =>
        openAt ? (
          <ExplorerPointMapLazy
            {...props}
            points={mapPoints}
            initialView={openAt}
            followSelected={false}
            onViewChange={onMapView}
            flyToBounds={resultFit?.box}
            flyToKey={resultFit?.key ?? 0}
            onSearchHere={handleSearchHere}
            searchRadiusMeters={MAP_SEARCH_RADIUS_METERS}
            searchHereLoading={loading}
            searchHereOptIn
            fitSearchKey={fitSearchKey}
            searchOrigin={searchOrigin}
          />
        ) : (
          <MapSkeleton />
        )
      }
    />
  )
}
