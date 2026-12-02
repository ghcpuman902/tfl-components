"use client"

import { useCallback, useMemo, useState, type ReactNode } from "react"
import {
  AddStopsSheet,
  EditorDiscovery,
  useDiscoveryFitPadding,
  useEditorMapSlot,
  useInPhoneEditorSheet,
} from "@/components/board/customise/editor-sheet"
import { Search, Undo2Icon } from "lucide-react"
import {
  CustomiseEditorMap,
  PinPreview,
} from "@/components/board/customise/editor-map"
import { OrderedLineList } from "@/components/board/customise/ordered-line-list"
import {
  BoardStationHeader,
  ChosenMark,
  HeightStepper,
  PanelTargetNote,
  SectionHeading,
  StatusDots,
  TEXT_LINK,
  statusOnBoard,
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
  dockCounts,
} from "@/components/home/place-search"
import { cn } from "@/lib/utils"
import {
  addLine,
  moveLineToTop,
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
  selectRiverPier,
  trainsMapStations,
  nearMeFitBounds,
  lngLatBoundsOfPoints,
} from "@/lib/tfl/customise-editor-map"
import { filterExplorerRiverPoints } from "@/lib/tfl/explorer-river-search"
import {
  buildRiverRouteLines,
  riverPierLabelRanks,
} from "@/lib/tfl/river-route-map"
import { formatBikePointId } from "@/lib/tfl/board-panels"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"
import type { PlaceHit } from "@/lib/tfl/homepage-live/search"
import type { SearchMode } from "@/lib/tfl/homepage-live/search-mode"
import { LINE_ORDER } from "tfl-ts"
import { filterRiverBusLineIds } from "@/lib/tfl/river-bus"
import { tidyDisplayName } from "@/lib/tfl/display-name"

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
  />
)

/** A picked station as the Board's stop: its own id, else a member the Board knows. */
const pickStationHit = (api: CustomiseController, hit: PlaceHit) => {
  if (hit.kind !== "station") return
  const known = (id: string) =>
    api.stations.some(
      (station) => station.id === id || station.aliasIds.includes(id)
    )
  api.pickStation([hit.id, ...hit.stopIds].find(known) ?? hit.id)
}

/** Station field and the Board's header for it. */
const StationField = ({
  api,
  showName,
  discovery,
  children,
}: {
  api: CustomiseController
  /** Put the chosen station's name in the field instead of the placeholder. */
  showName?: boolean
  /** In the two-column modal the field sits over the map, like Buses. */
  discovery?: boolean
  children?: ReactNode
}) => {
  const field = (
    <EditorSearch
      api={api}
      mode="rail"
      placeholder="Station"
      restingValue={showName && api.stopId ? api.stationName : undefined}
      onSelect={(hit) => pickStationHit(api, hit)}
    />
  )
  const wide = useEditorMapSlot() != null && discovery === true
  return (
    <div className={wide ? "space-y-3" : "-mt-4 space-y-3"}>
      {wide ? <EditorDiscovery>{field}</EditorDiscovery> : field}
      {api.stopId ? <BoardStationHeader name={api.stationName} /> : null}
      {children}
    </div>
  )
}

/** Trains: the station, its lines in board order, Hidden, Height. */
export const TrainsEditor = ({ api }: { api: CustomiseController }) => {
  const serving = api.servingLines.map((line) => line.lineId)
  const on = api.railLines.length > 0 ? api.railLines : serving
  const hidden = serving.filter((id) => !on.includes(id))
  const points = trainsMapStations(
    api.search.stations,
    api.stopId,
    api.search.near
  )
  const pickFromMap = (id: string, aliasIds: readonly string[] = []) => {
    const known = (candidate: string) =>
      api.stations.some(
        (station) =>
          station.id === candidate || station.aliasIds.includes(candidate)
      )
    api.pickStation([id, ...aliasIds].find(known) ?? id)
  }
  return (
    <>
      <StationField api={api} discovery>
        <CustomiseEditorMap
          points={points}
          selectedId={api.stopId}
          initialView={boardStopView(api.search.near)}
          onSelect={(point) => pickFromMap(point.id, point.aliasIds ?? [])}
        />
      </StationField>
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

/** Cycle hire: map of nearby docks, the search field, the list, Height. */
export const CycleEditor = ({ api }: { api: CustomiseController }) => {
  const ids = api.cycleDocks
  const { docks, ready: docksReady } = useCycleDocks(ids)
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
  const nearbyDocks = pointsByDistance(nearby, origin).slice(0, 8)
  const previewDock = points.find((dock) => dock.id === previewId)
  const item = (id: string) => {
    const dock = docks[ids.indexOf(id)]
    return {
      name: dock ? tidyDisplayName(dock.name) : "this dock",
      body: (
        <span className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2">
          <span className="min-w-0 flex-1">
            <span className="block text-base text-pretty">
              {dock ? tidyDisplayName(dock.name) : " "}
            </span>
            <span className="block text-sm text-pretty text-muted-foreground">
              {dock ? dockCounts(dock) : " "}
            </span>
          </span>
          {dock ? <DockMarker dock={dock} /> : null}
        </span>
      ),
    }
  }
  const nearbyDocksList =
    nearbyDocks.length > 0 ? (
        <section aria-label="Nearby docks" data-nearby-list
          className={
            discoverySheet
              ? // Takes only the space left under the field and the map, so neither shrinks over it.
                cn("min-h-0 flex-1 basis-0 overflow-y-auto overscroll-contain px-4", SCROLL_GUTTER)
              : discoveryWide
                ? cn("min-h-0 overflow-y-auto overscroll-contain px-4", SCROLL_GUTTER)
                : "space-y-1"
          }>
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
        if (chosen.has(dock.id)) return
        seedCycleDock(dock)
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
      ) : api.cycleDocksCustom ? (
        <p className="text-sm text-muted-foreground">No dock yet.</p>
      ) : ready && points.length === 0 ? (
        <p role="status" className="text-sm text-muted-foreground">
          {nothingNearLine(api.stationName)}
        </p>
      ) : null}
      {panelShown(api.layout, "cycle") ? (
        <HeightStepper api={api} kind="cycle" />
      ) : null}
    </>
  )
}

const pierPointLabel = (point: ExplorerPoint) => pierMapLabel(point.name)

/** River boats: central Thames map of every pier; off the board until one is picked. */
export const RiverEditor = ({ api }: { api: CustomiseController }) => {
  const [query, setQuery] = useState("")
  const { piers, ready } = useRiverMapPiers()
  const origin = api.search.near ?? {
    lat: CENTRAL_THAMES_VIEW.lat,
    lon: CENTRAL_THAMES_VIEW.lon,
  }
  const ranked = pointsByDistance(piers, origin)
  const searched = query.trim()
    ? pointsByDistance(filterExplorerRiverPoints(piers, query), origin)
    : []
  const list = query.trim() ? searched : ranked
  const pick = (id: string) => {
    const next = selectRiverPier(id)
    if (next) api.setRiverStop(next)
  }
  const heading = query.trim() ? "Matching piers" : "Piers, nearest first"
  const routeLines = useMemo(() => buildRiverRouteLines(piers), [piers])
  const pierRanks = useMemo(() => riverPierLabelRanks(piers), [piers])
  const pierLabelRank = useCallback(
    (point: ExplorerPoint) => pierRanks.get(point.id),
    [pierRanks]
  )
  return (
    <>
      <div className="-mt-4">
        <div className="flex h-[4.5rem] items-center gap-3 border-b border-foreground bg-transparent sm:h-[5.5rem]">
          <Search className="size-7 shrink-0" aria-hidden />
          <input
            type="text"
            aria-label="Find a pier"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Find a pier"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-12 min-w-0 flex-1 bg-transparent text-3xl leading-none text-foreground outline-none placeholder:[font-size:var(--placeholder-size,inherit)] placeholder:text-muted-foreground sm:h-16 sm:text-5xl"
          />
        </div>
      </div>
      <div>
        <div className="sticky top-[-1rem] isolate z-20 -mx-4 bg-background px-4 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-[-8px] after:h-2 after:bg-background">
          <CustomiseEditorMap
            points={piers}
            selectedId={api.riverStopId}
            initialView={RIVER_EDITOR_OPEN_VIEW}
            fitBounds={RIVER_EDITOR_OPEN_BOUNDS}
            fitPadding={RIVER_EDITOR_OPEN_PADDING}
            symbolAvoidEdges
            pointLabel={pierPointLabel}
            pointLabelRank={pierLabelRank}
            stationCircleFill={RIVER_SERVICES_HEX}
            routeLines={routeLines}
            onSelect={(point) => pick(point.id)}
          />
        </div>
        {ready && list.length > 0 ? (
          <section
            aria-labelledby="customise-river-piers"
            className="space-y-1 pt-5"
          >
            <SectionHeading id="customise-river-piers">
              {heading}
            </SectionHeading>
            <ul aria-label={heading}>
              {list.map((pier) => (
                <SearchResultRow
                  key={pier.id}
                  name={pier.name}
                  detail={
                    pier.id === api.riverStopId ? "On the board" : undefined
                  }
                  routes={filterRiverBusLineIds(pier.lineIds)}
                  onSelect={() => pick(pier.id)}
                />
              ))}
            </ul>
          </section>
        ) : null}
      </div>
      {panelShown(api.layout, "river") ? (
        <HeightStepper api={api} kind="river" />
      ) : null}
    </>
  )
}

const STATUS_FIRST = 7

/** Line status: the station, its lines first, the rest in your order, Hidden. */
export const StatusEditor = ({ api }: { api: CustomiseController }) => {
  const [all, setAll] = useState(false)
  const on = statusOnBoard(api)
  const shown = all ? on : on.slice(0, STATUS_FIRST)
  const hidden = api.statusOnlyThese
    ? LINE_ORDER.filter((id) => !api.statusLines.includes(id))
    : []
  const hide = (id: string) => {
    api.setStatusLines(removeLine(on, id), "remove")
    if (!api.statusOnlyThese) api.setStatusOnlyThese(true)
  }
  const show = (id: string) => {
    const next = addLine(api.statusLines, id)
    api.setStatusLines(next, "add")
    if (LINE_ORDER.every((line) => next.includes(line)))
      api.setStatusOnlyThese(false)
  }
  return (
    <>
      <StationField api={api} showName>
        <p className="text-sm text-muted-foreground">
          {api.statusFollows
            ? `Lines at ${api.stationName} first, then your order.`
            : "Your order, top first."}
        </p>
        {api.statusPending ? (
          <button
            type="button"
            className={TEXT_LINK}
            onClick={api.followStationLines}
          >
            Use the lines at {api.stationName}
          </button>
        ) : api.undoStationLines ? (
          <button
            type="button"
            className={TEXT_LINK}
            onClick={api.undoStationLines}
          >
            <Undo2Icon className="mr-1.5 size-4" aria-hidden />
            Undo: back to your order
          </button>
        ) : null}
      </StationField>
      <section aria-labelledby="customise-status-on" className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <SectionHeading id="customise-status-on">On the board</SectionHeading>
          <span className="pt-2">
            <StatusDots lines={on} />
          </span>
        </div>
        <OrderedLineList
          label="Line status order"
          ids={shown}
          flush
          onPlace={(id, index) =>
            api.setStatusLines(placeLine(on, id, index), "drag")
          }
          onTop={(id) => api.setStatusLines(moveLineToTop(on, id), "top")}
          footer={
            on.length > STATUS_FIRST ? (
              <p className="flex min-h-11 items-center justify-between text-sm text-muted-foreground">
                <span>
                  {all
                    ? `${on.length} lines`
                    : `${on.length - shown.length} more lines`}
                </span>
                <button
                  type="button"
                  className="min-h-11 text-foreground underline underline-offset-4"
                  onClick={() => setAll((value) => !value)}
                >
                  {all ? "Show fewer" : `Show all ${on.length}`}
                </button>
              </p>
            ) : null
          }
          hidden={{
            hint: "Drag a line here to leave it out",
            ids: hidden,
            canHide: () => on.length > 1,
            onHide: hide,
            onShow: show,
          }}
        />
      </section>
    </>
  )
}
