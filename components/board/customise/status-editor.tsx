"use client"

import {
  useDocumentDark,
  useNetworkSegments,
  useStatusRouteLines,
} from "@/components/board/customise/use-network-lines"
import { useState } from "react"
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
import { OrderedLineList } from "@/components/board/customise/ordered-line-list"
import {
  ChosenMark,
  SectionHeading,
  StatusModeSwitch,
  lineName,
  statusOnBoard,
} from "@/components/board/customise/parts"
import type { CustomiseController } from "@/components/board/customise/types"
import { LineBadge } from "@/components/tfl/brand/line-badge"
import {
  moveLineToTop,
  placeLine,
} from "@/lib/tfl/board-customise"
import {
  ROW_HOVER,
  SCROLL_HIDDEN_BAR,
} from "@/components/home/place-search"
import { cn } from "@/lib/utils"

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

/** A mouse on a device that hovers: a tap never lights a row (same guard as Buses). */
const pointsWithHover = (event: { pointerType: string }) =>
  event.pointerType === "mouse" && window.matchMedia("(hover: hover)").matches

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
      <span data-row-action className="flex w-11 shrink-0 justify-center">
        <ChosenMark chosen={chosen} className="mt-0" />
      </span>
    </button>
  </li>
)

/** A small note after a row's chip ("added", "at station"). */
const RowPill = ({ children }: { children: string }) => (
  <span className="shrink-0 whitespace-nowrap rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
    {children}
  </span>
)

/**
 * Line status tabs each have their own ordered list. Discovery shows the
 * whole network; hovering a line draws it on top of the map.
 */
export const StatusEditor = ({ api }: { api: CustomiseController }) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const mapSlot = useEditorMapSlot()
  const discoveryWide = mapSlot != null
  const discoverySheet = useInPhoneEditorSheet()
  const dark = useDocumentDark()
  const segments = useNetworkSegments()
  const on = statusOnBoard(api)
  const chosen = new Set(on)
  // Every line is on the board: nothing to add, so no Add lines.
  const canAdd = LINE_ORDER.some((id) => !chosen.has(id))
  // Wide: the map's open part is what the line list's panel leaves (at most half).
  const fitPadding = useDiscoveryFitPadding(true) ?? NARROW_PADDING
  const routeLines = useStatusRouteLines(segments, on.join(","), hoveredId, dark)
  const shown = on
  const hidden = api.statusTab === "all" ? api.allLinesHidden : []
  const atDefault = api.statusTab === "stations" ? api.myStationsAtDefault : api.allLinesAtDefault
  const hide = (id: string) => {
    if (api.statusTab === "stations") api.removeMyStationsLine(id)
    else api.removeAllLinesLine(id)
  }
  const show = (id: string) => {
    if (api.statusTab === "stations") api.addMyStationsLine(id)
    else api.showAllLinesLine(id)
  }
  const reorder = (ids: readonly string[]) => {
    if (api.statusTab === "stations") api.setMyStationsOrder(ids)
    else api.setAllLinesOrder(ids)
  }
  // The board always reports at least one line, as the Hidden zone does.
  const toggle = (id: string) => {
    if (!chosen.has(id)) show(id)
    else if (on.length > 1) hide(id)
  }
  const hoverRow = (id: string) => (over: boolean) =>
    setHoveredId((current) => (over ? id : current === id ? null : current))

  const networkList = (
    <section
      aria-label="Every line"
      data-network-lines
      className={
        discoverySheet
          ? cn("min-h-0 flex-1 basis-0 scroll-py-1 overflow-y-auto overscroll-contain px-4", SCROLL_HIDDEN_BAR)
          : discoveryWide
            ? cn("min-h-0 scroll-py-1 overflow-y-auto overscroll-contain px-4", SCROLL_HIDDEN_BAR)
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
      points={NO_POINTS}
      // A line is chosen from the list or by clicking it.
      onSelect={() => undefined}
      initialView={NETWORK_VIEW}
      fitBounds={NETWORK_BOUNDS}
      fitPadding={fitPadding}
      routeLines={routeLines}
      onRouteLineHover={setHoveredId}
      onRouteLineSelect={setPreviewId}
      preview={
        previewId ? (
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

  return (
    <>
      <StatusModeSwitch api={api} />
      {discoveryWide && !discoverySheet ? (
        <EditorDiscovery>{networkList}</EditorDiscovery>
      ) : null}
      {discoverySheet ? null : editorMap}
      {discoveryWide || discoverySheet ? null : networkList}
      <section aria-labelledby="customise-status-on" className="space-y-1">
        <div className="flex min-h-11 items-center justify-between gap-3">
          <div className="flex min-h-11 items-center">
            <SectionHeading id="customise-status-on">On the board</SectionHeading>
          </div>
          <button
            type="button"
            disabled={atDefault}
            onClick={api.statusTab === "stations" ? api.resetMyStations : api.resetAllLines}
            className={cn("flex min-h-11 items-center text-sm underline underline-offset-4", atDefault ? "cursor-default text-muted-foreground/60 no-underline" : "text-foreground")}
          >
            Reset to default
          </button>
        </div>
        <OrderedLineList
          label="Line status order"
          ids={shown}
          flush
          item={(id) => ({
            name: lineName(id),
            body: (
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <LineBadge lineId={id} name={lineName(id)} className="shrink-0" />
                {api.statusTab === "stations" && api.myStationsAdded.includes(id) ? (
                  <RowPill>added</RowPill>
                ) : null}
                {api.statusTab === "all" && api.statusStationLines.includes(id) ? (
                  <RowPill>at station</RowPill>
                ) : null}
              </span>
            ),
          })}
          rowAtStation={(id) => api.statusTab === "all" && api.statusStationLines.includes(id)}
          rowClassName={(id) => api.statusTab === "all" && api.statusStationLines.includes(id) ? "bg-foreground/[0.06]" : undefined}
          onPlace={(id, index) =>
            reorder(placeLine(on, id, index))
          }
          onTop={(id) => reorder(moveLineToTop(on, id))}
          menuRemove={{ onRemove: hide, canRemove: () => on.length > 1 }}
          footer={
            discoverySheet ? (
              <div className={canAdd ? "pt-2" : undefined}>
                <AddStopsSheet label="Add lines" showTrigger={canAdd}>
                  <div className="shrink-0">{editorMap}</div>
                  {networkList}
                </AddStopsSheet>
              </div>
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
