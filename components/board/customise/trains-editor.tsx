"use client"

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import type { MapView } from "@/components/explorer/explorer-point-map"
import {
  AddStopsSheet,
  EditorDiscovery,
  useDiscoveryFitPadding,
  useEditorMapSlot,
  useInPhoneEditorSheet,
} from "@/components/board/customise/editor-sheet"
import {
  CustomiseEditorMap,
  PinPreview,
} from "@/components/board/customise/editor-map"
import { EditorSearch } from "@/components/board/customise/editors"
import { OrderedLineList } from "@/components/board/customise/ordered-line-list"
import {
  ChosenMark,
  HeightStepper,
  PanelTargetNote,
  SectionHeading,
} from "@/components/board/customise/parts"
import type { CustomiseController } from "@/components/board/customise/types"
import { SCROLL_HIDDEN_BAR, SearchResultRow } from "@/components/home/place-search"
import { KeptStationName } from "@/components/board/customise/kept-stop-name"
import {
  addLine,
  moveLineToTop,
  panelShown,
  placeLine,
  removeLine,
} from "@/lib/tfl/board-customise"
import {
  boardStopView,
  lngLatBoundsOfPoints,
  nearMeFitBounds,
  pointsByDistance,
  pointInBounds,
  stationToExplorerPoint,
  trainsMapStations,
} from "@/lib/tfl/customise-editor-map"
import {
  WIDE_FRAME_SPAN,
  withMinimumFrame,
} from "@/lib/tfl/board-trains-stations"
import {
  useDocumentDark,
  useNetworkSegments,
  useStatusRouteLines,
} from "@/components/board/customise/use-network-lines"
import { useSettledUserView } from "@/components/board/customise/use-editor-map-points"
import { shortStationName, tidyDisplayName } from "@/lib/tfl/display-name"
import { getLineNameTiers, railLineModeName } from "@/lib/tfl/line-names"
import { cn } from "@/lib/utils"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"

const MODE_LABEL: Readonly<Record<string, string>> = {
  tube: "Tube",
  "elizabeth-line": "Elizabeth line",
  dlr: "DLR",
  overground: "Overground",
  tram: "Tram",
}

/** How many nearby stations the list offers under the field. */
const NEARBY_STATIONS = 8

/** Trains: several stations (one Trains section each), the map, one line list, Height. */
export const TrainsEditor = ({ api }: { api: CustomiseController }) => {
  const ids = api.boardStopId ? [api.boardStopId, ...api.moreStopIds] : []
  // Two-column modal: search and nearby rows float over the map on the right.
  const mapSlot = useEditorMapSlot()
  const discoveryWide = mapSlot != null
  // Phone: discovery is its own sheet over the mode config (Add stations).
  const discoverySheet = useInPhoneEditorSheet()
  const [searching, setSearching] = useState(false)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [located, setLocated] = useState<{ lat: number; lon: number }>()
  // While typing, the listed stations are pins too and the map frames them.
  const [results, setResults] = useState<readonly ExplorerPoint[] | null>(null)

  /** The id the Board knows for a catalogue station (its own, else a member's). */
  const boardId = (point: { id: string; aliasIds?: readonly string[] }) => {
    const known = (candidate: string) =>
      api.stations.some(
        (station) =>
          station.id === candidate || station.aliasIds.includes(candidate)
      )
    return [point.id, ...(point.aliasIds ?? [])].find(known) ?? point.id
  }
  const isChosen = (point: { id: string; aliasIds?: readonly string[] }) =>
    ids.some(
      (id) => point.id === id || (point.aliasIds ?? []).includes(id)
    ) || ids.includes(boardId(point))
  const toggle = (point: { id: string; aliasIds?: readonly string[] }) => {
    const chosen = ids.find(
      (id) => point.id === id || (point.aliasIds ?? []).includes(id)
    )
    api.toggleStation(chosen ?? boardId(point))
  }

  const { view: userView, onViewChange: onUserView } = useSettledUserView()
  const origin = located ??
    api.search.near ?? { lat: 51.5154, lon: -0.1415 }
  const chosenPoints = ids.flatMap((id) => {
    const station = api.search.stations.find(
      (candidate) => candidate.id === id || candidate.aliasIds?.includes(id)
    )
    return station ? [stationToExplorerPoint(station)] : []
  })
  const nearPoints = trainsMapStations(api.search.stations, null, origin)
  // Stations are static: the map shows every one at once, wherever it is, no search needed.
  const allPoints = trainsMapStations(
    api.search.stations,
    null,
    origin,
    Number.POSITIVE_INFINITY
  )
  const seen = new Set<string>()
  const basePoints = [...chosenPoints, ...allPoints].filter((point) => {
    if (seen.has(point.id)) return false
    seen.add(point.id)
    return true
  })
  const points = results
    ? [...basePoints, ...results.filter((point) => !seen.has(point.id))]
    : basePoints
  const chosenIds = new Set(points.filter(isChosen).map((point) => point.id))
  // A wide frame (results far apart) shows them as the larger, always-named station marks, so they
  // read among the other stations. A close frame needs no help, and the larger marks' names
  // would pile up on twin stations (Tower Gateway, Victoria). One Set per result list.
  const resultKey = (results ?? []).map((point) => point.id).join(",")
  const resultSpan = results?.length ? lngLatBoundsOfPoints(results) : null
  const wideFrame =
    resultSpan != null &&
    (resultSpan.east - resultSpan.west > WIDE_FRAME_SPAN.lon ||
      resultSpan.north - resultSpan.south > WIDE_FRAME_SPAN.lat)
  const resultIds = useMemo(
    () => (wideFrame && resultKey ? new Set(resultKey.split(",")) : undefined),
    [wideFrame, resultKey]
  )
  // One result is a point: give it about a kilometre each way so the streets around it read.
  const resultBounds = results?.length
    ? withMinimumFrame(lngLatBoundsOfPoints(results))
    : undefined
  // The panel sits over the map's top at rest too (nearest list), so every fit pads for it.
  const framePadding = useDiscoveryFitPadding(discoveryWide)
  // At rest, and again after a clear: the chosen stations and the nearest ones (every station is drawn).
  // Taken once when the stations first load, so choosing or removing one never moves the camera.
  // The opening view as the camera settled on it, and when to go back to it (after a search is cleared).
  const [latestView, setLatestView] = useState<MapView | null>(null)
  const [openingView, setOpeningView] = useState<MapView | null>(null)
  const [backKey, setBackKey] = useState(0)
  const [leftHome, setLeftHome] = useState(false)
  const hadResults = Boolean(results?.length)
  if ((hadResults || located) && !leftHome) {
    // The first search (or Near me): keep the camera as it had settled, to come back to.
    setLeftHome(true)
    setOpeningView(latestView)
  }
  const wasResultsRef = useRef(false)
  useEffect(() => {
    if (!hadResults && wasResultsRef.current && !located) setBackKey((key) => key + 1)
    wasResultsRef.current = hadResults
  }, [hadResults, located])
  const [homeBounds, setHomeBounds] = useState<
    ReturnType<typeof lngLatBoundsOfPoints>
  >(null)
  if (homeBounds == null && chosenPoints.length + nearPoints.length > 0) {
    setHomeBounds(lngLatBoundsOfPoints([...chosenPoints, ...nearPoints]))
  }
  // Once the user pans, the list follows what the map shows (the stations nearest its centre).
  const nearbyCandidates = (
    userView
      ? pointsByDistance(allPoints.filter((point) => point.lat != null && point.lon != null && pointInBounds({ lat: point.lat, lon: point.lon }, userView.bounds)), userView.center)
      : pointsByDistance(nearPoints, origin)
  ).slice(
    0,
    NEARBY_STATIONS
  )
  const nearbyStations = [...chosenPoints, ...nearbyCandidates].filter(
    (point, index, list) => list.findIndex((other) =>
      [point.id, ...(point.aliasIds ?? [])].some((id) => id === other.id || other.aliasIds?.includes(id))
    ) === index
  )
  const preview = points.find((point) => point.id === previewId)

  const nameOf = (id: string) => {
    const point = chosenPoints.find(
      (candidate) => candidate.id === id || candidate.aliasIds?.includes(id)
    )
    const station = api.stations.find(
      (candidate) => candidate.id === id || candidate.aliasIds.includes(id)
    )
    return tidyDisplayName(
      (id === api.boardStopId ? api.stationName : undefined) ??
        station?.name ??
        point?.name ??
        id
    )
  }
  const linesOf = (id: string) =>
    chosenPoints.find(
      (candidate) => candidate.id === id || candidate.aliasIds?.includes(id)
    )?.lineIds ?? []

  // One line list for the board (N1): every chosen station's lines.
  const serving = [
    ...new Set([
      ...api.servingLines.map((line) => line.lineId),
      ...ids.flatMap((id) => linesOf(id)),
    ]),
  ]
  const on = api.railLines.length > 0 ? api.railLines : serving
  const hidden = serving.filter((id) => !on.includes(id))
  // The network under the stations: chosen lines drawn on top.
  const networkLines = useStatusRouteLines(
    useNetworkSegments(),
    on.join(","),
    null,
    useDocumentDark()
  )

  // Two listed stations with one name (the two Bethnal Greens): each row says its mode and lines.
  const contextOfPoint = (
    point: ExplorerPoint,
    among: readonly ExplorerPoint[]
  ) => {
    const name = shortStationName(point.name)
    if (!among.some((other) => other.id !== point.id && shortStationName(other.name) === name))
      return undefined
    const chosen = ids.find((id) => point.id === id || (point.aliasIds ?? []).includes(id))
    const candidates = [chosen, boardId(point), point.id, ...(point.aliasIds ?? [])]
    const context = candidates.flatMap((id) =>
      api.stations.filter((station) => station.id === id || (id != null && station.aliasIds.includes(id)))
    ).find((station) => station.context)?.context
    if (context) return context
    const lines = point.lineIds ?? []
    const modes = lines.map((id) => {
      const mode = railLineModeName(id)
      return MODE_LABEL[mode] ?? mode
    })
    return [...new Set([...modes, ...lines.slice(0, 3).map((id) => getLineNameTiers(id).middle)])].join(" · ") || undefined
  }
  const nearbyList =
    nearbyStations.length > 0 ? (
      <section
        aria-label="Nearby stations"
        data-nearby-list
        className={
          discoverySheet
            ? // Takes only the space left under the field and the map, so neither shrinks over it.
              cn("min-h-0 flex-1 basis-0 overflow-y-auto overscroll-contain px-4", SCROLL_HIDDEN_BAR)
            : discoveryWide
              ? cn("min-h-0 overflow-y-auto overscroll-contain px-4", SCROLL_HIDDEN_BAR)
              : "space-y-1"
        }
      >
        <ul>
          {nearbyStations.map((point) => (
            <SearchResultRow
              key={point.id}
              id={point.id}
              aliasIds={point.aliasIds}
              name={tidyDisplayName(point.name)}
              detail={contextOfPoint(point, nearbyStations)}
              lines={point.lineIds}
              onSelect={() => toggle(point)}
              pressed={isChosen(point)}
              end={<ChosenMark chosen={isChosen(point)} />}
              hovered={hoveredId === point.id}
              onHoverChange={(hovered) =>
                setHoveredId(hovered ? point.id : null)
              }
            />
          ))}
        </ul>
      </section>
    ) : null

  // Two chosen stations with one name (the two Bethnal Greens): each row says its mode and lines.
  const contextOf = (id: string) => {
    const name = nameOf(id)
    if (!ids.some((other) => other !== id && nameOf(other) === name)) return undefined
    return api.stations.find(
      (candidate) => candidate.id === id || candidate.aliasIds.includes(id)
    )?.context
  }
  /** A chosen station's ids: its own, and its hub and member ids, so search rows find its name. */
  const idsOf = (id: string) => {
    const station = api.stations.find(
      (candidate) => candidate.id === id || candidate.aliasIds.includes(id)
    )
    return [id, ...(station ? [station.id, ...station.aliasIds] : [])]
  }
  const stationItem = (id: string) => {
    const context = contextOf(id)
    return {
      name: context ? `${nameOf(id)}, ${context}` : nameOf(id),
      body: (
        <span className="min-w-0 flex-1 text-base leading-snug text-pretty">
          <KeptStationName ids={idsOf(id)} name={nameOf(id)} />
          {context ? (
            <span
              data-station-context
              className="block text-sm text-muted-foreground"
            >
              {context}
            </span>
          ) : null}
        </span>
      ),
    }
  }
  const stationList = (
    <OrderedLineList
      label="Stations, in board order"
      ids={ids}
      flush
      item={stationItem}
      onPlace={(id, index) => api.placeStation(id, index)}
      onRemove={(id) => api.toggleStation(id)}
    />
  )


  const editorMap = (
    <CustomiseEditorMap
      points={points}
      routeLines={networkLines}
      selectedIds={chosenIds}
      emphasisIds={resultIds}
      hoveredId={hoveredId}
      onHoverChange={setHoveredId}
      initialView={boardStopView(api.search.near)}
      // Once the opening view has settled it is kept as it was; a clear goes back to exactly that.
      flyToBounds={
        resultBounds ??
        (located
          ? nearMeFitBounds(located, nearPoints)
          : openingView
            ? undefined
            : (homeBounds ?? undefined))
      }
      flyToView={openingView ?? undefined}
      flyToViewKey={backKey}
      onViewChange={(view) => {
        onUserView(view)
        // Only the camera's own moves before any search: the settled opening view is the last of them.
        if (!view.byUser && !leftHome) setLatestView(view)
      }}
      userLocation={located}
      // The frame sits in the map's open part, below the panel.
      fitPadding={framePadding}
      onSelect={(point) => setPreviewId(point.id)}
      preview={
        preview ? (
          <PinPreview
            name={tidyDisplayName(preview.name)}
            chosen={isChosen(preview)}
            onToggle={() => toggle(preview)}
            onClose={() => setPreviewId(null)}
          >
            <ul>
              <SearchResultRow
                id={preview.id}
                aliasIds={preview.aliasIds}
                name={tidyDisplayName(preview.name)}
                detail={contextOfPoint(preview, points)}
                lines={preview.lineIds}
                onSelect={() => {
                  toggle(preview)
                  if (!isChosen(preview)) setPreviewId(null)
                }}
              />
            </ul>
          </PinPreview>
        ) : null
      }
    />
  )
  const field = (between?: ReactNode) => (
    <EditorSearch
      between={between}
      api={api}
      mode="rail"
      placeholder="Add a station"
      chosenIds={ids}
      onSelect={(hit) => {
        if (hit.kind !== "station") return
        const point = { id: hit.id, aliasIds: hit.stopIds }
        // A chosen result's mark is the tick: choosing it again removes it.
        toggle(point)
      }}
      onSelectRange={(hits) => {
        const stops = hits.flatMap((hit) => {
          if (hit.kind !== "station") return []
          const point = { id: hit.id, aliasIds: hit.stopIds }
          return isChosen(point) ? [] : [boardId(point)]
        })
        if (stops.length) api.pickStations(stops)
      }}
      onLocate={setLocated}
      onOpenChange={setSearching}
      onResultPoints={setResults}
    />
  )
  return (
    <>
      {discoverySheet ? (
        <AddStopsSheet label="Add stations">
          {field(editorMap)}
          {searching ? null : nearbyList}
        </AddStopsSheet>
      ) : discoveryWide ? (
        <EditorDiscovery>
          {field()}
          {searching ? null : nearbyList}
        </EditorDiscovery>
      ) : (
        <div className="-mt-4">{field()}</div>
      )}
      {discoverySheet ? null : editorMap}
      {discoveryWide || discoverySheet ? null : nearbyList}
      {ids.length > 0 ? (
        <section aria-labelledby="customise-rail-stations" className="space-y-1">
          <SectionHeading id="customise-rail-stations">Stations</SectionHeading>
          {stationList}
        </section>
      ) : api.stationName && api.stationName !== "your station" ? (
        // The Board follows its own station (none chosen yet): name it, so the lines below have an owner.
        <section aria-labelledby="customise-rail-stations" className="space-y-1">
          <SectionHeading id="customise-rail-stations">Stations</SectionHeading>
          <ul className="border-y border-border">
            <li
              data-board-station
              className="flex min-h-14 items-center py-2.5 text-base leading-snug text-pretty"
            >
              {tidyDisplayName(api.stationName)}
            </li>
          </ul>
        </section>
      ) : null}
      <PanelTargetNote api={api} kind="rail" />
      {on.length > 0 ? (
        <section aria-labelledby="customise-rail-lines" className="space-y-1">
          <SectionHeading id="customise-rail-lines">
            Lines, in board order
          </SectionHeading>
          <OrderedLineList
            label="Lines, in board order"
            ids={on}
            flush
            onPlace={(id, index) => api.setRailLines(placeLine(on, id, index))}
            onTop={(id) => api.setRailLines(moveLineToTop(on, id))}
            hidden={{
              hint: "Drag a line here to hide it",
              ids: hidden,
              canHide: () => on.length > 1,
              onHide: (id) => api.setRailLines(removeLine(on, id)),
              onShow: (id) => api.setRailLines(addLine(on, id)),
            }}
          />
        </section>
      ) : null}
      {panelShown(api.layout, "rail") ? (
        <HeightStepper api={api} kind="rail" />
      ) : null}
    </>
  )
}
