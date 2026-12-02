"use client"

import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { Undo2Icon } from "lucide-react"
import { LINE_ORDER } from "tfl-ts"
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
  BoardStationHeader,
  ChosenMark,
  SectionHeading,
  StatusDots,
  TEXT_LINK,
  lineName,
  statusOnBoard,
} from "@/components/board/customise/parts"
import type { CustomiseController } from "@/components/board/customise/types"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"
import { lngLatBoundsOfPoints } from "@/lib/tfl/customise-editor-map"
import type { PlaceHit } from "@/lib/tfl/homepage-live/search"
import { LineBadge } from "@/components/tfl/brand/line-badge"
import {
  addLine,
  moveLineToTop,
  placeLine,
  removeLine,
} from "@/lib/tfl/board-customise"
import {
  loadNetworkSegments,
  resultFrame,
  statusNetworkRouteLines,
  type NetworkSegment,
} from "@/lib/tfl/status-network-map"
import {
  ROW_HOVER,
  SCROLL_GUTTER,
  SearchResultRow,
} from "@/components/home/place-search"
import { tidyDisplayName } from "@/lib/tfl/display-name"
import { cn } from "@/lib/utils"

const STATUS_FIRST = 7

/** The whole network: Tube, Overground, Elizabeth line, DLR and trams. */
const NETWORK_BOUNDS = {
  west: -0.62,
  east: 0.32,
  south: 51.36,
  north: 51.72,
} as const
const NETWORK_VIEW = { lat: 51.52, lon: -0.13, zoom: 9.4 } as const
// Map props are effect dependencies: stable values, never fresh literals per render.
const NO_POINTS: readonly [] = []
const NARROW_PADDING = 16
const ZOOM_CLEAR_PX = 64
/** Phone results: clear of the zoom buttons on the right, so a pin never sits under them. */
const PHONE_RESULTS_PADDING = { top: 36, right: 64, bottom: 36, left: 36 }

/** A mouse on a device that hovers: a tap never lights a row (same guard as Buses). */
const pointsWithHover = (event: { pointerType: string }) =>
  event.pointerType === "mouse" && window.matchMedia("(hover: hover)").matches

const subscribeDark = (onChange: () => void) => {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  })
  return () => observer.disconnect()
}
const useDocumentDark = () =>
  useSyncExternalStore(
    subscribeDark,
    () => document.documentElement.classList.contains("dark"),
    () => false
  )

const useNetworkSegments = () => {
  const [segments, setSegments] = useState<readonly NetworkSegment[]>([])
  useEffect(() => {
    let live = true
    loadNetworkSegments()
      .then((loaded) => {
        if (live) setSegments(loaded)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  return segments
}

/**
 * The map's lines, rebuilt only when the board's lines (as an id list), the
 * hovered line or the theme change, so the map does not reload its data on
 * every render (typing in the field re-renders the editor).
 */
const useStatusRouteLines = (
  segments: readonly NetworkSegment[],
  onKey: string,
  hoveredId: string | null,
  dark: boolean
) =>
  useMemo(
    () =>
      statusNetworkRouteLines(
        segments,
        new Set(onKey ? onKey.split(",") : []),
        hoveredId,
        dark
      ),
    [segments, onKey, hoveredId, dark]
  )

/** A picked station as the Board's stop: its own id, else a member the Board knows. */
const pickStationIds = (
  api: CustomiseController,
  id: string,
  memberIds: readonly string[]
) => {
  const known = (candidate: string) =>
    api.stations.some(
      (station) =>
        station.id === candidate || station.aliasIds.includes(candidate)
    )
  api.pickStation([id, ...memberIds].find(known) ?? id)
}

/** Whether a station point is the Board's own station (by id or a member id). */
const isBoardStation = (api: CustomiseController, point: ExplorerPoint) =>
  api.stopId != null &&
  (point.id === api.stopId || (point.aliasIds ?? []).includes(api.stopId))

const pickStationHit = (api: CustomiseController, hit: PlaceHit) => {
  if (hit.kind === "station") pickStationIds(api, hit.id, hit.stopIds)
}

/** One line in the network list: its badge, then + or the square tick. */
const NetworkLineRow = ({
  id,
  chosen,
  hovered,
  onToggle,
  onHoverChange,
}: {
  id: string
  chosen: boolean
  hovered: boolean
  onToggle: () => void
  onHoverChange: (hovered: boolean) => void
}) => (
  <li
    data-status-line={id}
    className={cn(
      "flex min-h-12 items-center border-b border-border last:border-b-0",
      hovered && ROW_HOVER
    )}
    onPointerEnter={(event) => {
      if (pointsWithHover(event)) onHoverChange(true)
    }}
    onPointerLeave={(event) => {
      if (pointsWithHover(event)) onHoverChange(false)
    }}
  >
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onToggle}
      className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-2 py-2 text-left"
    >
      <span className="min-w-0 flex-1">
        <LineBadge lineId={id} name={lineName(id)} />
      </span>
      <ChosenMark chosen={chosen} />
    </button>
  </li>
)

/**
 * Line status: config on the left (the Board's station, the order, Hidden);
 * discovery on the right is the whole-network map with the station field over
 * it and every line under the field. Lines on the board are in colour, the
 * rest faded; hovering a row or a line lights it on both.
 */
export const StatusEditor = ({ api }: { api: CustomiseController }) => {
  const [all, setAll] = useState(false)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [previewId, setPreviewId] = useState<string | null>(null)
  // A clicked station result pin opens its card with Add, as in Trains.
  const [stationPreview, setStationPreview] = useState<ExplorerPoint | null>(null)
  const [searching, setSearching] = useState(false)
  // While typing: the station results, pinned on the network map and framed once per result set.
  const [results, setResults] = useState<readonly ExplorerPoint[] | null>(null)
  const [searched, setSearched] = useState(false)
  const mapSlot = useEditorMapSlot()
  const discoveryWide = mapSlot != null
  const discoverySheet = useInPhoneEditorSheet()
  const dark = useDocumentDark()
  const segments = useNetworkSegments()
  const on = statusOnBoard(api)
  const chosen = new Set(on)
  // Wide: the map's open part is what the field and its panel leave (at most half).
  const panelPadding = useDiscoveryFitPadding(true)
  const points = results?.length ? results : NO_POINTS
  // A new result set is framed once; after a clear the camera returns to the whole network.
  const frame = results?.length
    ? resultFrame(lngLatBoundsOfPoints(results))
    : searched
      ? NETWORK_BOUNDS
      : undefined
  const hasResults = Boolean(results?.length)
  // Results keep clear of the zoom buttons at the foot, on the right; one object per panel height.
  const fitPadding = useMemo(
    () =>
      panelPadding
        ? hasResults
          ? { ...panelPadding, right: ZOOM_CLEAR_PX, bottom: ZOOM_CLEAR_PX }
          : panelPadding
        : hasResults
          ? PHONE_RESULTS_PADDING
          : NARROW_PADDING,
    [panelPadding, hasResults]
  )
  const routeLines = useStatusRouteLines(segments, on.join(","), hoveredId, dark)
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
  // The board always reports at least one line, as the Hidden zone does.
  const toggle = (id: string) => {
    if (!chosen.has(id)) show(id)
    else if (on.length > 1) hide(id)
  }
  const hoverRow = (id: string) => (over: boolean) =>
    setHoveredId((current) => (over ? id : current === id ? null : current))

  const boardStation = api.stations.find(
    (station) =>
      api.stopId != null &&
      (station.id === api.stopId || station.aliasIds.includes(api.stopId))
  )
  const boardStationIds = api.stopId
    ? [api.stopId, ...(boardStation ? [boardStation.id, ...boardStation.aliasIds] : [])]
    : []

  const field = (between?: ReactNode) => (
    <EditorSearch
      between={between}
      api={api}
      mode="rail"
      placeholder="Station"
      restingValue={api.stopId ? api.stationName : undefined}
      // The Board's station is ticked in the results. It is the only one, so choosing it again keeps it.
      chosenIds={boardStationIds}
      onSelect={(hit) => pickStationHit(api, hit)}
      onOpenChange={setSearching}
      onResultPoints={(found) => {
        setResults(found)
        if (found?.length) setSearched(true)
      }}
    />
  )
  const networkList = (
    <section
      aria-label="Every line"
      data-network-lines
      className={
        discoverySheet
          ? cn("min-h-0 flex-1 basis-0 overflow-y-auto overscroll-contain px-4", SCROLL_GUTTER)
          : discoveryWide
            ? cn("min-h-0 overflow-y-auto overscroll-contain px-4", SCROLL_GUTTER)
            : "space-y-1"
      }
    >
      <ul className="border-y border-border">
        {LINE_ORDER.map((id) => (
          <NetworkLineRow
            key={id}
            id={id}
            chosen={chosen.has(id)}
            hovered={hoveredId === id}
            onToggle={() => toggle(id)}
            onHoverChange={hoverRow(id)}
          />
        ))}
      </ul>
    </section>
  )
  const editorMap = (
    <CustomiseEditorMap
      points={points}
      // A line is chosen from the list or by clicking it; a station result pin opens its card.
      onSelect={(point) => {
        setPreviewId(null)
        setStationPreview(point)
      }}
      flyToBounds={frame}
      initialView={NETWORK_VIEW}
      fitBounds={NETWORK_BOUNDS}
      fitPadding={fitPadding}
      routeLines={routeLines}
      onRouteLineHover={setHoveredId}
      onRouteLineSelect={(id) => {
        setStationPreview(null)
        setPreviewId(id)
      }}
      preview={
        stationPreview ? (
          <PinPreview
            name={tidyDisplayName(stationPreview.name)}
            chosen={isBoardStation(api, stationPreview)}
            // The Board keeps one station: Add picks this one. Once it is the Board's, the card
            // shows only that state (the tick), with no Remove.
            removable={false}
            onToggle={() =>
              pickStationIds(api, stationPreview.id, stationPreview.aliasIds ?? [])
            }
            onClose={() => setStationPreview(null)}
          >
            <ul>
              <SearchResultRow
                name={tidyDisplayName(stationPreview.name)}
                lines={stationPreview.lineIds}
                onSelect={() =>
                  pickStationIds(api, stationPreview.id, stationPreview.aliasIds ?? [])
                }
                pressed={isBoardStation(api, stationPreview)}
                // Chosen: the card has no button below, so no hairline either.
                bare={isBoardStation(api, stationPreview)}
                end={
                  isBoardStation(api, stationPreview) ? (
                    <ChosenMark chosen />
                  ) : undefined
                }
              />
            </ul>
          </PinPreview>
        ) : previewId ? (
          <PinPreview
            name={lineName(previewId)}
            chosen={chosen.has(previewId)}
            onToggle={() => toggle(previewId)}
            onClose={() => setPreviewId(null)}
          >
            <LineBadge lineId={previewId} name={lineName(previewId)} />
          </PinPreview>
        ) : null
      }
    />
  )
  const statusSummary = {
    count: on.length,
    noun: on.length === 1 ? "line" : "lines",
    items: (
      <ul className="border-y border-border">
        {on.map((id) => (
          <NetworkLineRow
            key={id}
            id={id}
            chosen
            hovered={hoveredId === id}
            onToggle={() => toggle(id)}
            onHoverChange={hoverRow(id)}
          />
        ))}
      </ul>
    ),
  }
  return (
    <>
      {discoverySheet ? (
        <AddStopsSheet label="Add lines" summary={statusSummary}>
          {field(editorMap)}
          {searching ? null : networkList}
        </AddStopsSheet>
      ) : discoveryWide ? (
        <EditorDiscovery>
          {field()}
          {searching ? null : networkList}
        </EditorDiscovery>
      ) : (
        <div className="-mt-4">{field()}</div>
      )}
      {discoverySheet ? null : editorMap}
      {discoveryWide || discoverySheet ? null : networkList}
      <div className="space-y-3">
        {api.stopId ? <BoardStationHeader name={api.stationName} /> : null}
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
      </div>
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
