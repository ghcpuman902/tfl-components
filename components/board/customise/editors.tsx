"use client"

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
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
import { OrderedLineList } from "@/components/board/customise/ordered-line-list"
import {
  ChosenMark,
  HeightStepper,
  SectionHeading,
} from "@/components/board/customise/parts"
import type { CustomiseController } from "@/components/board/customise/types"
import {
  seedCycleDock,
  useCycleDocks,
} from "@/components/board/customise/use-cycle-docks"
import {
  useCycleDocksInView,
  useNearbyCycleMapPoints,
  useSettledUserView,
  useRiverMapPiers,
} from "@/components/board/customise/use-editor-map-points"
import {
  DockMarker,
  PlaceSearch,
  SCROLL_GUTTER,
  SearchResultRow,
  SearchResultRoutes,
  dockCounts,
} from "@/components/home/place-search"
import { cn } from "@/lib/utils"
import {
  panelShown,
  placeLine,
  removeLine,
} from "@/lib/tfl/board-customise"
import {
  CENTRAL_THAMES_VIEW,
  RIVER_EDITOR_OPEN_BOUNDS,
  RIVER_EDITOR_OPEN_PADDING,
  RIVER_EDITOR_OPEN_VIEW,
  RIVER_SERVICES_HEX,
  boardStopView,
  nothingNearLine,
  pierMapLabel,
  pointsByDistance,
  nearMeFitBounds,
  lngLatBoundsOfPoints,
} from "@/lib/tfl/customise-editor-map"
import {
  buildRiverRouteLines,
  riverPierLabelRanks,
} from "@/lib/tfl/river-route-map"
import { formatBikePointId } from "@/lib/tfl/board-panels"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"
import type { PlaceHit } from "@/lib/tfl/homepage-live/search"
import type { SearchMode } from "@/lib/tfl/homepage-live/search-mode"
import { filterRiverBusLineIds } from "@/lib/tfl/river-bus"
import { tidyDisplayName } from "@/lib/tfl/display-name"
import { pierFrame } from "@/lib/tfl/river-piers"

/** The homepage search, limited to one kind of place, at the top of an editor. */
export const EditorSearch = ({
  api,
  mode,
  placeholder,
  chosenIds,
  onSelect = () => undefined,
  onSelectDock,
  restingValue,
  onLocate,
  onOpenChange,
  between,
  onResultPoints,
  piers,
}: {
  api: CustomiseController
  mode: SearchMode
  placeholder: string
  chosenIds?: readonly string[]
  onSelect?: (hit: PlaceHit) => void
  onSelectDock?: (dock: ExplorerPoint) => void
  restingValue?: string
  onLocate?: (at: { lat: number; lon: number }) => void
  onOpenChange?: (open: boolean) => void
  /** Phone Add stops sheet: the editor's map, between the field and the results. */
  between?: ReactNode
  /** While typing: the listed results, for the editor's map. */
  onResultPoints?: (points: readonly ExplorerPoint[] | null) => void
  /** River: the piers to search. */
  piers?: readonly ExplorerPoint[]
}) => (
  <PlaceSearch
    // In the two-column modal and the phone's Add stops sheet the open view stays in its container.
    contained={useEditorMapSlot() != null || between != null}
    between={between}
    onResultPoints={onResultPoints}
    onOpenChange={onOpenChange}
    stations={api.search.stations}
    hubStationIds={api.search.hubStationIds}
    anchor={api.search.near}
    mode={mode}
    placeholder={placeholder}
    chosenIds={chosenIds}
    onSelect={onSelect}
    onSelectDock={onSelectDock}
    restingValue={restingValue}
    onLocate={onLocate}
    piers={piers}
  />
)

/** The saved Board is still being read: a square placeholder row, never "nothing chosen yet". */
const SavedBoardLoading = () => (
  <div aria-hidden data-saved-loading className="flex min-h-14 animate-pulse flex-col justify-center border-y border-border py-2">
    <span className="block h-6 w-2/3 bg-muted" />
    <span className="block h-5 w-1/3 bg-muted" />
  </div>
)

/** Cycle hire: map of nearby docks, the search field, the list, Height. */
export const CycleEditor = ({ api }: { api: CustomiseController }) => {
  const ids = api.cycleDocks
  const { docks, ready: docksReady, unknownIds } = useCycleDocks(ids)
  // A dock an old link names that TfL does not know leaves the selection: no empty row.
  const unknownKey = unknownIds.join(",")
  useEffect(() => {
    if (!unknownKey) return
    const drop = new Set(unknownKey.split(","))
    api.setCycleDocks(ids.filter((id) => !drop.has(formatBikePointId(id))))
    // Only when TfL's answer names new unknown docks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unknownKey])
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  // Two-column modal: search and nearby rows float over the map on the right.
  const discoveryWide = useEditorMapSlot() != null
  // Phone: discovery is its own sheet over the mode config (Add stops).
  const discoverySheet = useInPhoneEditorSheet()
  const [searching, setSearching] = useState(false)
  const [previewId, setPreviewId] = useState<string | null>(null)
  // "Near me": the map flies to you and the nearest docks, in place.
  const [located, setLocated] = useState<{ lat: number; lon: number }>()
  const origin = located ??
    api.search.near ?? {
      lat: CENTRAL_THAMES_VIEW.lat,
      lon: CENTRAL_THAMES_VIEW.lon,
    }
  const { points: basePoints, nearby, ready } = useNearbyCycleMapPoints(origin, docks)
  // While typing: the search's docks, pinned on this map and framed once per result set.
  const [results, setResults] = useState<readonly ExplorerPoint[] | null>(null)
  // Panned or zoomed by the user: every dock in view, with no search.
  const { view, onViewChange } = useSettledUserView()
  const inView = useCycleDocksInView(view)
  const points = useMemo(() => {
    const seen = new Set(basePoints.map((dock) => dock.id))
    const found = results ? results.filter((dock) => !seen.has(dock.id)) : []
    for (const dock of found) seen.add(dock.id)
    return [...basePoints, ...found, ...inView.filter((dock) => !seen.has(dock.id))]
  }, [basePoints, results, inView])
  const resultBounds = results?.length ? lngLatBoundsOfPoints(results) : undefined
  const resultsPadding = useDiscoveryFitPadding(Boolean(results?.length))
  // After a search, the camera comes back to the docks it framed before.
  const [searched, setSearched] = useState(false)
  const homeBounds = useMemo(
    () => (searched ? lngLatBoundsOfPoints(basePoints) : undefined),
    [searched, basePoints]
  )
  const chosenKey = ids.map(formatBikePointId).join(",")
  const chosen = useMemo(
    () => new Set(chosenKey ? chosenKey.split(",") : []),
    [chosenKey]
  )
  const noCounts = useMemo(
    () =>
      new Set(
        // Search results carry no counts (TfL's search sends none); only known docks can be "no data".
        basePoints
          .filter((dock) => dock.bikes == null && dock.spaces == null)
          .map((dock) => dock.id)
      ),
    [basePoints]
  )
  // The nearest docks; a chosen one stays, marked, so a second tap takes it off.
  // Once the user pans, the list follows what the map shows (the docks nearest its centre).
  const nearbyDocks = (
    view
      ? pointsByDistance(points, view.center)
      : pointsByDistance(nearby, origin)
  ).slice(0, 8)
  const previewDock = points.find((dock) => dock.id === previewId)
  const item = (id: string) => {
    const dock = docks[ids.indexOf(id)]
    return {
      name: dock ? tidyDisplayName(dock.name) : "this dock",
      body: (
        <span className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2">
          {dock ? (
            <span className="min-w-0 flex-1">
              <span className="block text-base text-pretty">{tidyDisplayName(dock.name)}</span>
              <span className="block text-sm text-pretty text-muted-foreground">{dockCounts(dock)}</span>
            </span>
          ) : docksReady ? (
            <span className="min-w-0 flex-1 text-sm text-pretty text-muted-foreground">
              Could not load this dock.
            </span>
          ) : (
            // Square bars of the final row's size until the dock arrives, so nothing jumps.
            <span aria-hidden data-dock-skeleton className="min-w-0 flex-1 animate-pulse">
              <span className="block h-6 w-2/3 bg-muted" />
              <span className="block h-5 w-1/3 bg-muted" />
            </span>
          )}
          {dock ? <DockMarker dock={dock} /> : null}
        </span>
      ),
    }
  }
  const nearbyListClass = discoverySheet
    ? cn("min-h-0 flex-1 basis-0 overflow-y-auto overscroll-contain px-4", SCROLL_GUTTER)
    : discoveryWide
      ? cn("min-h-0 overflow-y-auto overscroll-contain px-4", SCROLL_GUTTER)
      : "space-y-1"
  const nearbyDocksList =
    nearbyDocks.length === 0 && !ready ? (
      // Waiting on the server: square placeholder rows of a nearby row's height.
      <section aria-label="Nearby docks" data-nearby-loading className={nearbyListClass}>
        <ul aria-hidden>
          {Array.from({ length: 4 }, (_, at) => (
            <li key={at} className="flex min-h-14 animate-pulse flex-col py-2.5 border-b border-border">
              <span className="block h-[1.55rem] w-2/3 bg-muted" />
              <span className="block h-5 w-1/3 bg-muted" />
            </li>
          ))}
        </ul>
      </section>
    ) : nearbyDocks.length > 0 ? (
        // In the phone sheet it takes only the space left under the field and the map.
        <section aria-label="Nearby docks" data-nearby-list className={nearbyListClass}>
          <ul>
            {nearbyDocks.map((dock) => (
              <SearchResultRow
                key={dock.id}
                name={tidyDisplayName(dock.name)}
                detail={dockCounts(dock)}
                onSelect={() => {
                  if (!chosen.has(dock.id)) seedCycleDock(dock)
                  api.toggleCycleDock(dock.id)
                }}
                pressed={chosen.has(dock.id)}
                end={<ChosenMark chosen={chosen.has(dock.id)} />}
                hovered={hoveredId === dock.id}
                onHoverChange={(hovered) =>
                  setHoveredId(hovered ? dock.id : null)
                }
              />
            ))}
          </ul>
        </section>
      ) : null
  // Phone sheet 3: the compact selection summary (count, then inspect and deselect).
  const dockSummary = {
    count: ids.length,
    noun: ids.length === 1 ? "dock" : "docks",
    items: (
      <OrderedLineList
        label="Docks, in board order"
        ids={ids}
        flush
        item={item}
        onPlace={(id, index) => api.setCycleDocks(placeLine(ids, id, index))}
        onRemove={(id) => api.setCycleDocks(removeLine(ids, id))}
      />
    ),
  }
  const editorMap = (
    <CustomiseEditorMap
      points={points}
      selectedIds={chosen}
      hoveredId={hoveredId}
      onHoverChange={setHoveredId}
      unavailableIds={noCounts}
      initialView={boardStopView(api.search.near)}
      flyToBounds={
        resultBounds ??
        (located ? nearMeFitBounds(located, nearby) : (homeBounds ?? undefined))
      }
      userLocation={located}
      onViewChange={onViewChange}
      // Results frame and centre in the map's open part, below the results panel.
      fitPadding={resultsPadding}
      // Once, with the chosen docks and the nearby ones both in.
      fitToPoints={ready && docksReady}
      fitOnce
      symbolAvoidEdges
      onSelect={(point) => setPreviewId(point.id)}
      preview={
        previewDock ? (
          <PinPreview
            name={tidyDisplayName(previewDock.name)}
            chosen={chosen.has(previewDock.id)}
            onToggle={() => {
              if (!chosen.has(previewDock.id)) seedCycleDock(previewDock)
              api.toggleCycleDock(previewDock.id)
            }}
            onClose={() => setPreviewId(null)}
          >
            <div className="flex items-start gap-3">
              <span className="min-w-0 flex-1">
                <span className="block text-lg leading-snug text-pretty">
                  {tidyDisplayName(previewDock.name)}
                </span>
                <span className="block text-sm text-balance text-muted-foreground">
                  {dockCounts(previewDock)}
                </span>
              </span>
              <DockMarker dock={previewDock} />
            </div>
          </PinPreview>
        ) : null
      }
    />
  )
  const field = (between?: ReactNode) => (
    <EditorSearch
      between={between}
      api={api}
      mode="cycle"
      placeholder="Add a dock"
      chosenIds={ids.map(formatBikePointId)}
      onSelectDock={(dock) => {
        if (!chosen.has(dock.id)) seedCycleDock(dock)
        api.toggleCycleDock(dock.id)
      }}
      onLocate={setLocated}
      onOpenChange={setSearching}
      onResultPoints={(found) => {
        setResults(found)
        if (found?.length) setSearched(true)
      }}
    />
  )
  return (
    <>
      {discoverySheet ? (
        <AddStopsSheet label="Add docks" summary={dockSummary}>
          {field(editorMap)}
          {searching ? null : nearbyDocksList}
        </AddStopsSheet>
      ) : discoveryWide ? (
        <EditorDiscovery>
          {field()}
          {searching ? null : nearbyDocksList}
        </EditorDiscovery>
      ) : (
        <div className="-mt-4">{field()}</div>
      )}
      {discoverySheet ? null : editorMap}
      {discoveryWide || discoverySheet ? null : nearbyDocksList}
      {ids.length > 0 ? (
        <section aria-labelledby="customise-cycle-docks" className="space-y-1">
          <SectionHeading id="customise-cycle-docks">
            Docks, in board order
          </SectionHeading>
          <OrderedLineList
            label="Docks, in board order"
            ids={ids}
            flush
            item={item}
            onPlace={(id, index) =>
              api.setCycleDocks(placeLine(ids, id, index))
            }
            onRemove={(id) => api.setCycleDocks(removeLine(ids, id))}
          />
        </section>
      ) : !api.loaded || api.panelTarget("cycle") === "loading" ? (
        <SavedBoardLoading />
      ) : ready && points.length === 0 && !api.cycleDocksCustom ? (
        <p role="status" className="text-sm text-muted-foreground">
          {nothingNearLine(api.stationName)}
        </p>
      ) : (
        <p data-cycle-empty className="text-sm text-pretty text-muted-foreground">
          No dock yet. Search above, or use the + beside a dock, to add one.
        </p>
      )}
      {panelShown(api.layout, "cycle") ? (
        <HeightStepper api={api} kind="cycle" />
      ) : null}
    </>
  )
}

const pierPointLabel = (point: ExplorerPoint) => pierMapLabel(point.name)

/** River boats: every pier on a central Thames map, search over it, several piers in board order. */
export const RiverEditor = ({ api }: { api: CustomiseController }) => {
  const ids = api.riverStops
  const { piers, ready } = useRiverMapPiers()
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  // Two-column modal: search and the nearest piers float over the map on the right.
  const discoveryWide = useEditorMapSlot() != null
  // Phone: discovery is its own sheet over the mode config (Add piers).
  const discoverySheet = useInPhoneEditorSheet()
  const [searching, setSearching] = useState(false)
  const [previewId, setPreviewId] = useState<string | null>(null)
  // "Near me": the map flies to you and the nearest piers, in place.
  const [located, setLocated] = useState<{ lat: number; lon: number }>()
  const origin = located ??
    api.search.near ?? {
      lat: CENTRAL_THAMES_VIEW.lat,
      lon: CENTRAL_THAMES_VIEW.lon,
    }
  // Once the user pans, the list follows what the map shows.
  const { view: userView, onViewChange: onUserView } = useSettledUserView()
  // While typing: the matching piers, framed once per result set (every pier is already a pin).
  const [results, setResults] = useState<readonly ExplorerPoint[] | null>(null)
  const resultBounds = results?.length
    ? pierFrame(lngLatBoundsOfPoints(results))
    : undefined
  // After a search, the camera comes back to the central Thames view it opened on.
  const [searched, setSearched] = useState(false)
  const chosen = useMemo(() => new Set(ids), [ids])
  // The panel is open at rest too (the 8 nearest piers fill it), so every fit pads below it; none on the phone.
  const panelPadding = useDiscoveryFitPadding(Boolean(results?.length), true)
  const pierById = useMemo(
    () => new Map(piers.map((pier) => [pier.id, pier])),
    [piers]
  )
  const nearbyPiers = pointsByDistance(piers, userView?.center ?? origin).slice(0, 8)
  const previewPier = previewId ? pierById.get(previewId) : undefined
  const routeLines = useMemo(() => buildRiverRouteLines(piers), [piers])
  const pierRanks = useMemo(() => riverPierLabelRanks(piers), [piers])
  const pierLabelRank = useCallback(
    (point: ExplorerPoint) => pierRanks.get(point.id),
    [pierRanks]
  )
  const pierBody = (
    pier: ExplorerPoint | undefined,
    { card = false, detail }: { card?: boolean; detail?: string } = {}
  ) => (
    <span
      className={cn(
        "flex min-w-0 flex-1 flex-wrap items-start gap-x-3 gap-y-1",
        // A row keeps the list's row height; the pin card hugs its text.
        card ? "pb-1" : "min-h-14 py-2"
      )}
    >
      <span className="min-w-[min(100%,12rem)] flex-1">
        <span className="block text-base text-pretty">
          {pier ? tidyDisplayName(pier.name) : "Pier"}
        </span>
        {detail ? (
          <span className="block text-sm text-pretty text-muted-foreground">
            {detail}
          </span>
        ) : null}
      </span>
      {pier ? (
        <SearchResultRoutes routes={filterRiverBusLineIds(pier.lineIds)} />
      ) : null}
    </span>
  )
  const item = (id: string) => {
    const pier = pierById.get(id)
    return {
      name: pier ? tidyDisplayName(pier.name) : "this pier",
      body: pierBody(pier),
    }
  }
  const nearbyPiersList =
    ready && nearbyPiers.length > 0 ? (
      <section
        aria-label="Nearest piers"
        data-nearby-list
        className={
          discoverySheet
            ? // Takes only the space left under the field and the map, so neither shrinks over it.
              cn("min-h-0 flex-1 basis-0 overflow-y-auto overscroll-contain px-4", SCROLL_GUTTER)
            : discoveryWide
              ? cn("min-h-0 overflow-y-auto overscroll-contain px-4", SCROLL_GUTTER)
              : "space-y-1"
        }
      >
        <ul>
          {nearbyPiers.map((pier) => (
            <SearchResultRow
              key={pier.id}
              name={tidyDisplayName(pier.name)}
              routes={filterRiverBusLineIds(pier.lineIds)}
              onSelect={() => api.toggleRiverStop(pier.id)}
              pressed={chosen.has(pier.id)}
              end={<ChosenMark chosen={chosen.has(pier.id)} />}
              hovered={hoveredId === pier.id}
              onHoverChange={(hovered) => setHoveredId(hovered ? pier.id : null)}
            />
          ))}
        </ul>
      </section>
    ) : null
  // Phone sheet 3: the compact selection summary (count, then inspect and deselect).
  const pierSummary = {
    count: ids.length,
    noun: ids.length === 1 ? "pier" : "piers",
    items: (
      <OrderedLineList
        label="Piers, in board order"
        ids={ids}
        flush
        item={item}
        onPlace={(id, index) => api.setRiverStops(placeLine(ids, id, index))}
        onRemove={(id) => api.setRiverStops(removeLine(ids, id))}
      />
    ),
  }
  const editorMap = (
    <CustomiseEditorMap
      points={piers}
      selectedIds={chosen}
      hoveredId={hoveredId}
      onHoverChange={setHoveredId}
      onViewChange={onUserView}
      initialView={RIVER_EDITOR_OPEN_VIEW}
      fitBounds={RIVER_EDITOR_OPEN_BOUNDS}
      flyToBounds={
        resultBounds ??
        (located
          ? nearMeFitBounds(located, piers)
          : searched
            ? RIVER_EDITOR_OPEN_BOUNDS
            : undefined)
      }
      userLocation={located}
      // In the two-column modal the search panel holds the top of the map,
      // so every frame, the opening Thames view too, sits below it.
      fitPadding={panelPadding ?? RIVER_EDITOR_OPEN_PADDING}
      symbolAvoidEdges
      pointLabel={pierPointLabel}
      pointLabelRank={pierLabelRank}
      stationCircleFill={RIVER_SERVICES_HEX}
      routeLines={routeLines}
      onSelect={(point) => setPreviewId(point.id)}
      preview={
        previewPier ? (
          <PinPreview
            name={tidyDisplayName(previewPier.name)}
            chosen={chosen.has(previewPier.id)}
            onToggle={() => api.toggleRiverStop(previewPier.id)}
            onClose={() => setPreviewId(null)}
          >
            {pierBody(previewPier, { card: true })}
          </PinPreview>
        ) : null
      }
    />
  )
  const field = (between?: ReactNode) => (
    <EditorSearch
      between={between}
      api={api}
      mode="river"
      piers={piers}
      placeholder="Add a pier"
      chosenIds={ids}
      onSelectDock={(pier) => {
        api.toggleRiverStop(pier.id)
      }}
      onLocate={setLocated}
      onOpenChange={setSearching}
      onResultPoints={(found) => {
        setResults(found)
        if (found?.length) setSearched(true)
      }}
    />
  )
  return (
    <>
      {discoverySheet ? (
        <AddStopsSheet label="Add piers" summary={pierSummary}>
          {field(editorMap)}
          {searching ? null : nearbyPiersList}
        </AddStopsSheet>
      ) : discoveryWide ? (
        <EditorDiscovery>
          {field()}
          {searching ? null : nearbyPiersList}
        </EditorDiscovery>
      ) : (
        <div className="-mt-4">{field()}</div>
      )}
      {discoverySheet ? null : editorMap}
      {discoveryWide || discoverySheet ? null : nearbyPiersList}
      {ids.length > 0 ? (
        <section aria-labelledby="customise-river-piers" className="space-y-1">
          <SectionHeading id="customise-river-piers">
            Piers, in board order
          </SectionHeading>
          <OrderedLineList
            label="Piers, in board order"
            ids={ids}
            flush
            item={item}
            onPlace={(id, index) => api.setRiverStops(placeLine(ids, id, index))}
            onRemove={(id) => api.setRiverStops(removeLine(ids, id))}
          />
        </section>
      ) : !api.loaded || api.panelTarget("river") === "loading" ? (
        <SavedBoardLoading />
      ) : (
        <p data-river-empty className="text-sm text-muted-foreground">No pier yet.</p>
      )}
      {panelShown(api.layout, "river") ? (
        <HeightStepper api={api} kind="river" />
      ) : null}
    </>
  )
}
