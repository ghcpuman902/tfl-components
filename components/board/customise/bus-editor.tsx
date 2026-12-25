"use client"

import { memo, useEffect, useMemo, useState, type ReactNode } from "react"
import { getBoardBusStopDestinations } from "@/lib/tfl/board-place-search-action"
import { sharedRead } from "@/lib/tfl/shared-read"
import {
  AddStopsSheet,
  EditorDiscovery,
  useDiscoveryFitPadding,
  useEditorMapSlot,
  useInPhoneEditorSheet,
} from "@/components/board/customise/editor-sheet"
import { XIcon } from "lucide-react"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import {
  CustomiseEditorMap,
  PinPreview,
} from "@/components/board/customise/editor-map"
import { EditorSearch } from "@/components/board/customise/editors"
import {
  OrderedLineList,
  type OrderedItem,
} from "@/components/board/customise/ordered-line-list"
import {
  ChosenMark,
  HeightStepper,
  ICON_BUTTON,
  PanelTargetNote,
  SectionHeading,
  TEXT_LINK,
} from "@/components/board/customise/parts"
import type { CustomiseController } from "@/components/board/customise/types"
import {
  seedBusStop,
  useBusStops,
  type BusStopInfo,
} from "@/components/board/customise/use-bus-stops"
import {
  useAllBusStopDots,
  useBusMapPoints,
  useBusStopsInView,
  useNearbyBusMapPoints,
  useSettledUserView,
} from "@/components/board/customise/use-editor-map-points"
import { BusNumberChip } from "@/components/tfl/arrivals/bus-number-chip"
import { RouteChipColumn } from "@/components/home/route-chip-column"
import { busStopDisplayName, tidyDisplayName, towardsText } from "@/lib/tfl/display-name"
import { useDualPathArrivals } from "@/hooks/use-dual-path-arrivals"
import { busArrivalsRequest } from "@/lib/tfl/board-bus-stops"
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
  stopsWithoutLiveTimes,
} from "@/lib/tfl/customise-editor-map"
import { routesOf } from "@/lib/tfl/customise-selection"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"
import { dayRoutes } from "@/lib/tfl/homepage-live/search-groups"
import { ROW_HOVER, SCROLL_HIDDEN_BAR, SearchRowBody } from "@/components/home/place-search"
import { cn } from "@/lib/utils"

/** A mouse on a device that hovers: a tap (and the page moving under it) never lights a row. */
const pointsWithHover = (event: { pointerType: string }) =>
  event.pointerType === "mouse" && window.matchMedia("(hover: hover)").matches

/** Above the map's top zoom, so the dots never give way to pins for stops that are not listed. */
const DOTS_AT_EVERY_ZOOM = 24

const sameRoute = (
  row: { lineId?: string; lineName?: string },
  route: string
) =>
  (row.lineId ?? "").toLowerCase() === route.toLowerCase() ||
  (row.lineName ?? "").toLowerCase() === route.toLowerCase()

/** Route chips a stop's row shows; the rest are counted ("+15"). */

/** A stop's name, letter, direction and routes, in a row and in the map's preview. */
const StopBody = ({
  stop,
  allRoutes,
  searchId,
}: {
  stop: BusStopInfo | undefined
  /** The preview shows every route; a row fits what it can. */
  allRoutes?: boolean
  searchId?: string
}) => {
  const routes = dayRoutes(stop?.routes ?? [])
  // Nothing known yet: square bars of the final row's size, so Height and the lists never jump.
  if (!stop)
    return (
      <span
        data-stop-skeleton
        className="min-w-0 flex-1"
      >
        <span className="block text-lg leading-snug text-muted-foreground">Loading stop…</span>
        <span aria-hidden className="mt-0.5 block h-5 w-1/3 animate-pulse bg-muted" />
      </span>
    )
  return (
    <SearchRowBody
      name={busStopDisplayName(stop.name)}
      searchId={searchId}
      letter={stop.letter}
      nameFirst={!allRoutes}
      detail={stop.context}
      marks={<RouteChipColumn routes={routes} collapse={!allRoutes} widen={allRoutes} />}
    />
  )
}

type StopRowProps = {
  id: string
  stop: BusStopInfo | undefined
  noLiveTimes?: boolean
  /**
   * "remove": a ✕ takes the stop off. "toggle": in the nearby list, the whole
   * row adds the stop or takes it off. Both act through `api`.
   */
  action?: "remove" | "toggle"
  /** Present for an action; a new controller re-renders the row, so it never acts on old state. */
  api?: CustomiseController
  chosen?: boolean
  /** Its pin is under the pointer. */
  hovered: boolean
  /** A stable setter (the editor's `setHoveredId`), so typing does not re-render every row. */
  setHovered?: (id: string | null) => void
}

const sameStop = (a: BusStopInfo | undefined, b: BusStopInfo | undefined) =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.id === b.id &&
    a.name === b.name &&
    a.letter === b.letter &&
    a.context === b.context &&
    a.unknown === b.unknown &&
    a.routes.join(",") === b.routes.join(","))

/** A stop as the search lists it: name, letter, towards, routes, ✕ or its mark. */
const StopRow = memo(
  function StopRow({
    id,
    stop,
    action,
    api,
    chosen = false,
    hovered,
    setHovered,
  }: StopRowProps) {
    const onToggle =
      action === "toggle" && api
        ? () => {
            if (!chosen && stop) seedBusStop(stop)
            api.toggleBusStop(id)
          }
        : undefined
    const onRemove =
      action === "remove" && api ? () => api.toggleBusStop(id) : undefined
    const onHoverChange = (next: boolean) => setHovered?.(next ? id : null)
    const Body = onToggle ? "button" : "span"
    return (
      <li
        data-search-id={id}
        className={cn(
          "flex min-h-14 items-start gap-2 border-b border-border py-2.5 last:border-b-0",
          hovered && ROW_HOVER
        )}
        // A real pointer only: a tap must not leave the row lit (touch has no hover).
        onPointerEnter={(event) => {
          if (pointsWithHover(event)) onHoverChange(true)
        }}
        onPointerLeave={(event) => {
          if (pointsWithHover(event)) onHoverChange(false)
        }}
      >
        <Body
          {...(onToggle
            ? {
                type: "button" as const,
                // The second click of a double-click is not a second choice: the list may have moved under it.
                onClick: (event: React.MouseEvent) => {
                  if (event.detail > 1) return
                  onToggle()
                },
                "aria-pressed": chosen,
                "aria-label": stop ? `${busStopDisplayName(stop.name)}${stop.letter ? `, stop ${stop.letter}` : ""}${stop.context ? `, ${stop.context}` : ""}, bus stop` : id,
              }
            : {})}
          className={cn(
            "flex min-w-0 flex-1 items-start gap-3 text-left",
            onToggle && "cursor-pointer"
          )}
        >
          {/* Chosen and nearby rows alike: one name per stop in every view. */}
          <StopBody stop={stop} searchId={id} />
          {onToggle ? <span data-row-action className="flex w-11 shrink-0 justify-center"><ChosenMark chosen={chosen} /></span> : null}
        </Body>
        {onRemove ? (
          <Tooltip>
          <TooltipTrigger render={<button
            type="button"
            aria-label={`Remove ${stop?.name ?? id}${stop?.letter ? ` stop ${stop.letter}` : ""}`}
            data-row-action
            className={`${ICON_BUTTON} -my-1.5`}
            onClick={onRemove}
          />}><XIcon className="size-5" aria-hidden /></TooltipTrigger>
          <TooltipContent positionerClassName="pointer-events-none" className="pointer-events-none">Remove {stop?.name ?? id}{stop?.letter ? ` stop ${stop.letter}` : ""}</TooltipContent>
          </Tooltip>
        ) : null}
      </li>
    )
  },
  // Stops are rebuilt each render from the map's points; equal by value is equal.
  (prev, next) =>
    prev.id === next.id &&
    sameStop(prev.stop, next.stop) &&
    prev.noLiveTimes === next.noLiveTimes &&
    prev.action === next.action &&
    prev.api === next.api &&
    prev.chosen === next.chosen &&
    prev.hovered === next.hovered &&
    prev.setHovered === next.setHovered
)

type DestinationRow = {
  lineId?: string
  lineName?: string
  destinationName?: string
}

type StopRoutesSectionProps = {
  api: CustomiseController
  stop: BusStopInfo
  /** Live rows, only for each route's destination. */
  arrivals: readonly DestinationRow[]
  /** Timetable destinations at this stop, by lower-case route. */
  destinations: Readonly<Record<string, string>> | undefined
}

/** A route in the list: its chip, and where the next bus goes. */
/** The timetable's destination for a route at this stop, tidied. */
const timetableDestination = (
  destinations: Readonly<Record<string, string>> | undefined,
  route: string
) => {
  const destination = destinations?.[route.toLowerCase()]
  return destination ? tidyDisplayName(destination) : undefined
}

const routeItem =
  (
    arrivals: readonly DestinationRow[],
    destinations: Readonly<Record<string, string>> | undefined
  ) =>
  (route: string): OrderedItem => ({
    name: `route ${route}`,
    body: (
      <>
        <BusNumberChip label={route} />
        {/* Wraps under itself, so the chip and the first line stay at the row's top. */}
        <span className="min-w-0 flex-1 text-sm leading-5 text-pretty text-muted-foreground">
          {arrivals.find((row) => sameRoute(row, route))?.destinationName ??
            timetableDestination(destinations, route)}
        </span>
      </>
    ),
  })

/** One stop's routes in board order, with its own Hidden zone. Typing in the search leaves it alone. */
const StopRoutesSection = memo(
  function StopRoutesSection({
    api,
    stop,
    arrivals,
    destinations,
  }: StopRoutesSectionProps) {
    const item = routeItem(arrivals, destinations)
    const { routes } = stop
    const listed = routesOf(api.busStopRoutes, stop.id)?.filter((route) =>
      routes.includes(route)
    )
    // A list naming none of this stop's routes would leave nothing to show.
    const on = listed && listed.length > 0 ? listed : routes
    // Every route in the usual order is no filter at all (the URL stays short).
    const save = (next: readonly string[]) =>
      api.setBusStopRoutes(
        stop.id,
        next.length === routes.length &&
          next.every((route, index) => route === routes[index])
          ? undefined
          : next
      )
    const headingId = `customise-bus-routes-${stop.id}`
    const label = `Routes at ${stop.name}${stop.letter ? ` stop ${stop.letter}` : ""}, in board order`
    return (
      // The extra foot keeps the hide zone with its own stop, well apart from the next one.
      <section aria-labelledby={headingId} className="space-y-1 pb-2">
        <SectionHeading id={headingId}>{label}</SectionHeading>
        <OrderedLineList
          label={label}
          ids={on}
          flush
          align="top"
          item={item}
          onPlace={(route, index) => save(placeLine(on, route, index))}
          onTop={(route) => save(moveLineToTop(on, route))}
          hidden={{
            hint: "Drag a route here to hide it",
            ids: routes.filter((route) => !on.includes(route)),
            canHide: () => on.length > 1,
            onHide: (route) => save(removeLine(on, route)),
            onShow: (route) => save(addLine(on, route)),
          }}
        />
      </section>
    )
  },
  (prev, next) =>
    prev.api === next.api &&
    sameStop(prev.stop, next.stop) &&
    prev.arrivals === next.arrivals &&
    prev.destinations === next.destinations
)

/**
 * Buses: add a stop (the homepage search, bus stops only), the stops
 * (nearest to the Trains station until the user changes them), each stop's
 * routes in board order with a Hidden zone, Height.
 */
export const BusEditor = ({ api }: { api: CustomiseController }) => {
  const ids = api.busStops
  const { stops } = useBusStops(ids)
  // A stop an old link names that TfL does not know leaves the selection: no row named by its id.
  const unknownKey = stops
    .flatMap((stop) => (stop?.unknown ? [stop.id] : []))
    .join(",")
  useEffect(() => {
    if (!unknownKey) return
    const drop = new Set(unknownKey.split(","))
    api.setBusStops(ids.filter((id) => !drop.has(id)))
    // Only when TfL's answer names new unknown stops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unknownKey])
  const { points: boardPoints, ready: boardReady } = useBusMapPoints(ids)
  const chosenKey = ids.join(",")
  const chosenIds = useMemo(
    () => new Set(chosenKey ? chosenKey.split(",") : []),
    [chosenKey]
  )
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  // Two-column modal: search and nearby rows float over the map on the right.
  const mapSlot = useEditorMapSlot()
  const discoveryWide = mapSlot != null
  // Phone: discovery is its own sheet over the mode config (Add stops).
  const discoverySheet = useInPhoneEditorSheet()
  const [searching, setSearching] = useState(false)
  const [previewId, setPreviewId] = useState<string | null>(null)
  // "Near me": the map flies to you and the nearest stops, in place.
  const [located, setLocated] = useState<{ lat: number; lon: number }>()
  // Before "Near me", the stops around the Board's place.
  const {
    points: nearby,
    routes: nearbyRoutes,
    ready: nearbyReady,
  } = useNearbyBusMapPoints(located ?? api.search.near)
  // Chosen stops stay in the list, marked, so a second click takes them off.
  const nearbyStopCandidates = pointsByDistance(
    // Individual stops a route serves, as the search lists them.
    nearby.filter((point) => (nearbyRoutes.get(point.id)?.length ?? 0) > 0),
    located ?? api.search.near ?? { lat: 51.5074, lon: -0.1278 }
  ).slice(0, 8)
  // Zoomed in past a threshold, every stop in view is a lettered pin (zoomed out they stay dots).
  const { view: userView, onViewChange: onUserView } = useSettledUserView()
  const { points: inView, routes: inViewRoutes } = useBusStopsInView(userView)
  // While typing: the search's results, pinned on this map and framed once per result set.
  const [results, setResults] = useState<readonly ExplorerPoint[] | null>(null)
  // Every stop is drawn at once as a dot (the cached stop index), like stations and piers.
  const allDots = useAllBusStopDots()
  const points = useMemo(() => {
    const seen = new Set(boardPoints.map((point) => point.id))
    const all = [
      ...boardPoints,
      ...[...nearby, ...inView].filter((point) => {
        if (seen.has(point.id)) return false
        seen.add(point.id)
        return true
      }),
    ]
    for (const point of all) seen.add(point.id)
    const found = results ? results.filter((point) => !seen.has(point.id)) : []
    for (const point of found) seen.add(point.id)
    return [...all, ...found]
  }, [boardPoints, nearby, inView, results])
  // The listed stops stay pins at every zoom; every other stop is a dot.
  const pinnedKey = [...boardPoints, ...nearby, ...inView, ...(results ?? [])]
    .map((point) => point.id)
    .join(",")
  const pinnedIds = useMemo(
    () => new Set(pinnedKey ? pinnedKey.split(",") : []),
    [pinnedKey]
  )
  const resultsPadding = useDiscoveryFitPadding(Boolean(results?.length))
  const resultBounds = results?.length
    ? lngLatBoundsOfPoints(results)
    : undefined
  // After a search, the camera comes back to the stops it framed before.
  const [searched, setSearched] = useState(false)
  const homeBounds = useMemo(
    () =>
      searched ? lngLatBoundsOfPoints([...boardPoints, ...nearby]) : undefined,
    [searched, boardPoints, nearby]
  )
  // Only for each route's destination.
  const arrivals = useDualPathArrivals({
    ...busArrivalsRequest(ids.join(",")),
    siteScope: "board",
  })
  const noTimesKey = [...stopsWithoutLiveTimes(ids, arrivals)].join(",")
  const noLiveTimes = useMemo(
    () => new Set(noTimesKey ? noTimesKey.split(",") : []),
    [noTimesKey]
  )
  // Timetable destinations, for routes with no bus due right now.
  const idsKey = ids.join(",")
  const [destinations, setDestinations] = useState<{
    key: string
    byStop: Record<string, Record<string, string>>
  }>({ key: "", byStop: {} })
  useEffect(() => {
    if (!idsKey) return
    let live = true
    void sharedRead(`bus-destinations:${idsKey}`, () => getBoardBusStopDestinations(idsKey.split(","))).then(
      (byStop) => {
        if (live) setDestinations({ key: idsKey, byStop })
      },
      () => {
        if (live) setDestinations({ key: idsKey, byStop: {} })
      }
    )
    return () => {
      live = false
    }
  }, [idsKey])

  const nearbyStops = [
    ...(userView ? pointsByDistance(inView, userView.center).slice(0, 8) : nearbyStopCandidates),
  ].filter((point, index, list) => list.findIndex((other) => other.id === point.id) === index)
  const stopOfPoint = (point: ExplorerPoint): BusStopInfo => ({
    id: point.id,
    name: busStopDisplayName(point.name),
    letter: point.stopLetter,
    context: towardsText(point.towards),
    routes: nearbyRoutes.get(point.id) ?? inViewRoutes.get(point.id) ?? [],
  })
  // A chosen stop the server has not answered for yet shows what the map and the nearby list know.
  const pointOf = new Map(
    [...boardPoints, ...nearby].map((point) => [point.id, point] as const)
  )
  const shown = ids.map((id, index) => {
    const point = pointOf.get(id)
    return stops[index] ?? (point ? stopOfPoint(point) : undefined)
  })
  const previewPoint = points.find((point) => point.id === previewId)
  const preview = previewPoint
    ? (shown.find((stop) => stop?.id === previewPoint.id) ??
      stopOfPoint(previewPoint))
    : undefined

  // Waiting on the server: square placeholder rows of the final height, so the panel is never empty
  // and nothing jumps when the stops arrive.
  const skeletonRows = (count: number) => (
    <ul className="border-y border-border" aria-hidden>
      {Array.from({ length: count }, (_, at) => (
        <StopRow
          key={at}
          id={`loading-${at}`}
          stop={undefined}
          hovered={false}
        />
      ))}
    </ul>
  )
  const nearbyStopsList =
    nearbyStops.length === 0 && ids.length === 0 && !nearbyReady ? (
      <section
        aria-label="Nearby stops"
        data-nearby-loading
        className={
          discoverySheet
            ? cn(
                "min-h-0 flex-1 basis-0 overflow-y-auto overscroll-contain px-4",
                SCROLL_HIDDEN_BAR
              )
            : discoveryWide
              ? cn(
                  "min-h-0 overflow-y-auto overscroll-contain px-4",
                  SCROLL_HIDDEN_BAR
                )
              : "space-y-1"
        }
      >
        {skeletonRows(4)}
      </section>
    ) : nearbyStops.length > 0 || ids.length > 0 ? (
      <section
        aria-label="Nearby stops"
        data-nearby-list
        className={
          discoverySheet
            ? // Takes only the space left under the field and the map, so neither shrinks over it.
              cn(
                "min-h-0 flex-1 basis-0 overflow-y-auto overscroll-contain px-4",
                SCROLL_HIDDEN_BAR
              )
            : discoveryWide
              ? cn(
                  "min-h-0 overflow-y-auto overscroll-contain px-4",
                  SCROLL_HIDDEN_BAR
                )
              : "space-y-1"
        }
      >
        <ul className="border-y border-border">
          {ids.map((id, index) => (
            <StopRow
              key={id}
              id={id}
              stop={shown[index]}
              noLiveTimes={noLiveTimes.has(id)}
              chosen
              action="toggle"
              api={api}
              hovered={hoveredId === id}
              setHovered={setHoveredId}
            />
          ))}
          {nearbyStops.filter((point) => !chosenIds.has(point.id)).map((point) => (
            <StopRow
              key={point.id}
              id={point.id}
              stop={stopOfPoint(point)}
              noLiveTimes={noLiveTimes.has(point.id)}
              chosen={chosenIds.has(point.id)}
              action="toggle"
              api={api}
              hovered={hoveredId === point.id}
              setHovered={setHoveredId}
            />
          ))}
        </ul>
      </section>
    ) : null

  const editorMap = (
    <CustomiseEditorMap
      points={points}
      selectedIds={chosenIds}
      hoveredId={hoveredId}
      onHoverChange={setHoveredId}
      unavailableIds={noLiveTimes}
      initialView={boardStopView(api.search.near)}
      flyToBounds={
        resultBounds ??
        (located ? nearMeFitBounds(located, nearby) : (homeBounds ?? undefined))
      }
      userLocation={located}
      busDots={allDots}
      // Dots at every zoom: only the listed stops (alwaysPinIds) are pins.
      pinMinZoom={DOTS_AT_EVERY_ZOOM}
      alwaysPinIds={pinnedIds}
      // Results frame and centre in the map's open part, below the results panel.
      fitPadding={resultsPadding}
      // Once, with the chosen stops and the nearby ones both in.
      fitToPoints={!located && boardReady && nearbyReady}
      fitOnce
      onViewChange={onUserView}
      onSelect={(point) => setPreviewId(point.id)}
      preview={
        preview ? (
          <PinPreview
            name={`${preview.name}${preview.letter ? ` stop ${preview.letter}` : ""}`}
            chosen={chosenIds.has(preview.id)}
            onToggle={() => {
              if (!chosenIds.has(preview.id)) seedBusStop(preview)
              api.toggleBusStop(preview.id)
            }}
            onClose={() => setPreviewId(null)}
          >
            <div className="flex items-start gap-2">
              <StopBody
                stop={preview}
                searchId={preview.id}
                allRoutes
              />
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
      mode="bus"
      placeholder="Add a bus stop"
      chosenIds={ids}
      onSelect={(hit) => {
        if (hit.kind !== "bus") return
        // A chosen result's mark is the tick: choosing it again removes it.
        if (ids.includes(hit.id)) {
          api.toggleBusStop(hit.id)
          return
        }
        // The hit already has the name, letter, direction and routes: the row shows at once.
        seedBusStop({
          id: hit.id,
          name: hit.name,
          letter: hit.stopLetter,
          context: towardsText(hit.towards),
          routes: hit.routes,
        })
        api.setBusStops([...ids, hit.id])
      }}
      onSelectRange={(hits) => {
        const added = new Set(ids)
        for (const hit of hits) {
          if (hit.kind !== "bus" || added.has(hit.id)) continue
          seedBusStop({
            id: hit.id, name: hit.name, letter: hit.stopLetter,
            context: towardsText(hit.towards), routes: hit.routes,
          })
          added.add(hit.id)
        }
        if (added.size > ids.length) api.setBusStops([...added])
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
        <AddStopsSheet label="Add stops">
          {field(editorMap)}
          {searching ? null : nearbyStopsList}
        </AddStopsSheet>
      ) : discoveryWide ? (
        <EditorDiscovery>
          {field()}
          {searching ? null : nearbyStopsList}
        </EditorDiscovery>
      ) : (
        <div className="-mt-4">{field()}</div>
      )}
      {discoverySheet ? null : editorMap}
      {discoveryWide || discoverySheet ? null : nearbyStopsList}
      <section aria-labelledby="customise-bus-stops" className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <SectionHeading id="customise-bus-stops">Stops</SectionHeading>
          {api.busStopsCustom ? (
            <button
              type="button"
              className={TEXT_LINK}
              onClick={api.resetBusStops}
            >
              Reset to nearest
            </button>
          ) : null}
        </div>
        {api.busStopsCustom || api.panelTarget("bus") === "ready" ? null : (
          <PanelTargetNote api={api} kind="bus" />
        )}
        {ids.length > 0 ? (
          <ul className="border-y border-border">
            {ids.map((id, index) => (
              <StopRow
                key={id}
                id={id}
                stop={shown[index]}
                noLiveTimes={noLiveTimes.has(id)}
                action="remove"
                api={api}
                hovered={hoveredId === id}
                setHovered={setHoveredId}
              />
            ))}
          </ul>
        ) : api.busStopsCustom ? (
          <p className="text-sm text-muted-foreground">No bus stop yet.</p>
        ) : api.panelTarget("bus") === "loading" ? (
          skeletonRows(2)
        ) : null}
      </section>
      {shown.map((stop) =>
        stop && stop.routes.length > 0 ? (
          <StopRoutesSection
            key={stop.id}
            api={api}
            stop={stop}
            arrivals={arrivals.data}
            destinations={destinations.byStop[stop.id]}
          />
        ) : null
      )}
      {panelShown(api.layout, "bus") ? (
        <HeightStepper api={api} kind="bus" />
      ) : null}
    </>
  )
}
