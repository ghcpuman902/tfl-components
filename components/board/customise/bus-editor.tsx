"use client"

import { useMemo, useState } from "react"
import { XIcon } from "lucide-react"
import { CustomiseEditorMap } from "@/components/board/customise/editor-map"
import { EditorSearch } from "@/components/board/customise/editors"
import {
  OrderedLineList,
  type OrderedItem,
} from "@/components/board/customise/ordered-line-list"
import {
  HeightStepper,
  ICON_BUTTON,
  PanelTargetNote,
  SectionHeading,
  TEXT_LINK,
} from "@/components/board/customise/parts"
import type { CustomiseController } from "@/components/board/customise/types"
import {
  useBusStops,
  type BusStopInfo,
} from "@/components/board/customise/use-bus-stops"
import {
  useBusMapPoints,
  useNearbyBusMapPoints,
} from "@/components/board/customise/use-editor-map-points"
import { BusNumberChip } from "@/components/tfl/arrivals/bus-number-chip"
import { RouteChipColumn } from "@/components/home/route-chip-column"
import { StopLetterBadge } from "@/components/tfl/arrivals/stop-letter-badge"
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
  nearMeFitBounds,
  pointsByDistance,
} from "@/lib/tfl/customise-editor-map"
import { routesOf } from "@/lib/tfl/customise-selection"
import { dayRoutes } from "@/lib/tfl/homepage-live/search-groups"

const sameRoute = (row: { lineId?: string; lineName?: string }, route: string) =>
  (row.lineId ?? "").toLowerCase() === route.toLowerCase() ||
  (row.lineName ?? "").toLowerCase() === route.toLowerCase()

/** A stop as the search lists it: name, letter, towards, routes, ✕. */
const StopRow = ({
  id,
  stop,
  onRemove,
  onAdd,
}: {
  id: string
  stop: BusStopInfo | undefined
  onRemove?: () => void
  /** In the nearby list: the whole row adds the stop, and there is no remove. */
  onAdd?: () => void
}) => {
  const Body = onAdd ? "button" : "span"
  return (
  <li className="flex min-h-14 items-start gap-1 border-b border-border py-2.5 last:border-b-0">
    <Body
      {...(onAdd ? { type: "button" as const, onClick: onAdd } : {})}
      className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 text-left"
    >
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-start text-lg leading-snug">
          <span className="min-w-0 flex-1 text-pretty">{stop?.name ?? " "}</span>
          {stop?.letter ? (
            <StopLetterBadge
              letter={stop.letter}
              size="sm"
              className="mt-0.5 ml-2 shrink-0"
            />
          ) : null}
        </span>
        <span className="block text-sm text-pretty text-muted-foreground">
          {stop?.context ?? " "}
        </span>
      </span>
      <RouteChipColumn
        routes={dayRoutes(stop?.routes ?? []).slice(0, 6)}
        className="max-w-[45%] pt-0.5"
      />
    </Body>
    {onRemove ? (
      <button
        type="button"
        aria-label={`Remove ${stop?.name ?? id}${stop?.letter ? ` stop ${stop.letter}` : ""}`}
        className={`${ICON_BUTTON} -my-1.5 -mr-2.5`}
        onClick={onRemove}
      >
        <XIcon className="size-5" aria-hidden />
      </button>
    ) : null}
  </li>
  )
}

/** One stop's routes in board order, with its own Hidden zone. */
const StopRoutesSection = ({
  api,
  stop,
  item,
}: {
  api: CustomiseController
  stop: BusStopInfo
  item: (route: string) => OrderedItem
}) => {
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
    <section aria-labelledby={headingId} className="space-y-1">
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
}

/**
 * Buses: add a stop (the homepage search, bus stops only), the stops
 * (nearest to the Trains station until the user changes them), each stop's
 * routes in board order with a Hidden zone, Height.
 */
export const BusEditor = ({ api }: { api: CustomiseController }) => {
  const ids = api.busStops
  const { stops } = useBusStops(ids)
  const { points: boardPoints } = useBusMapPoints(ids)
  // "Near me": the map flies to you and the nearest stops, in place.
  const [located, setLocated] = useState<{ lat: number; lon: number }>()
  // Before "Near me", the stops around the Board's place.
  const { points: nearby, routes: nearbyRoutes } = useNearbyBusMapPoints(
    located ?? api.search.near
  )
  const nearbyStops = pointsByDistance(
    // Individual stops a route serves, as the search lists them.
    nearby.filter(
      (point) =>
        !ids.includes(point.id) && (nearbyRoutes.get(point.id)?.length ?? 0) > 0
    ),
    located ?? api.search.near ?? { lat: 51.5074, lon: -0.1278 }
  ).slice(0, 8)
  const points = useMemo(() => {
    const seen = new Set(boardPoints.map((point) => point.id))
    return [...boardPoints, ...nearby.filter((point) => !seen.has(point.id))]
  }, [boardPoints, nearby])
  // Only for each route's destination.
  const arrivals = useDualPathArrivals({
    ...busArrivalsRequest(ids.join(",")),
    siteScope: "board",
  })

  const item = (route: string) => ({
    name: `route ${route}`,
    body: (
      <>
        <BusNumberChip label={route} />
        {/* Wraps under itself, so the chip and the first line stay at the row's top. */}
        <span className="min-w-0 flex-1 text-sm leading-5 text-pretty text-muted-foreground">
          {arrivals.data.find((row) => sameRoute(row, route))?.destinationName}
        </span>
      </>
    ),
  })

  return (
    <>
      <div className="-mt-4">
        <EditorSearch
          api={api}
          mode="bus"
          placeholder="Add a bus stop"
          chosenIds={ids}
          onSelect={(hit) => {
            if (hit.kind === "bus" && !ids.includes(hit.id))
              api.setBusStops([...ids, hit.id])
          }}
          onLocate={setLocated}
        />
      </div>
      <CustomiseEditorMap
        points={points}
        selectedId={ids[0] ?? null}
        initialView={boardStopView(api.search.near)}
        flyToBounds={located ? nearMeFitBounds(located, nearby) : undefined}
        userLocation={located}
        fitToPoints={!located && nearby.length > 0}
        onSelect={(point) => {
          if (!ids.includes(point.id)) api.setBusStops([...ids, point.id])
        }}
      />
      {nearbyStops.length > 0 ? (
        <section aria-label="Nearby stops" data-nearby-list className="space-y-1">
          <ul className="border-y border-border">
            {nearbyStops.map((point) => (
              <StopRow
                key={point.id}
                id={point.id}
                stop={{
                  id: point.id,
                  name: point.name,
                  letter: point.stopLetter,
                  context: point.towards ? `towards ${point.towards}` : undefined,
                  routes: nearbyRoutes.get(point.id) ?? [],
                }}
                onAdd={() => api.setBusStops([...ids, point.id])}
              />
            ))}
          </ul>
        </section>
      ) : null}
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
                stop={stops[index]}
                onRemove={() =>
                  api.setBusStops(ids.filter((item) => item !== id))
                }
              />
            ))}
          </ul>
        ) : api.busStopsCustom ? (
          <p className="text-sm text-muted-foreground">No bus stop yet.</p>
        ) : null}
      </section>
      {stops.map((stop) =>
        stop && stop.routes.length > 0 ? (
          <StopRoutesSection key={stop.id} api={api} stop={stop} item={item} />
        ) : null
      )}
      {panelShown(api.layout, "bus") ? (
        <HeightStepper api={api} kind="bus" />
      ) : null}
    </>
  )
}
