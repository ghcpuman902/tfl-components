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
  StatusDots,
  StatusModeSwitch,
  lineName,
  statusOnBoard,
} from "@/components/board/customise/parts"
import type { CustomiseController } from "@/components/board/customise/types"
import { LineBadge } from "@/components/tfl/brand/line-badge"
import {
  addLine,
  moveLineToTop,
  placeLine,
  removeLine,
} from "@/lib/tfl/board-customise"
import {
  ROW_HOVER,
  SCROLL_GUTTER,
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

/**
 * Line status: By station or By line at the top, then the order and Hidden;
 * discovery is the whole-network map with every line listed. All lines stay
 * in colour; hovering a line draws it on top. Adding, removing, reordering or
 * hiding a line makes the list the user's own (By line).
 */
export const StatusEditor = ({ api }: { api: CustomiseController }) => {
  const [showOtherLines, setShowOtherLines] = useState(false)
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
  const stationCount = api.statusStationLines.filter((id) => chosen.has(id)).length
  const hasOtherLines = api.statusByStation && stationCount > 0 && stationCount < on.length
  const shown = hasOtherLines && !showOtherLines ? on.slice(0, stationCount) : on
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
          // Same path and one-line floor as Hidden: removing picks By line.
          menuRemove={{ onRemove: hide, canRemove: () => on.length > 1 }}
          footer={
            hasOtherLines || discoverySheet ? (
              <>
                {hasOtherLines ? (
                  <p className="flex min-h-11 items-center justify-between text-sm text-muted-foreground">
                    <span>
                      {showOtherLines
                        ? `${on.length} lines`
                        : `${on.length - stationCount} more lines`}
                    </span>
                    <button
                      type="button"
                      className="min-h-11 text-foreground underline underline-offset-4"
                      aria-expanded={showOtherLines}
                      onClick={() => setShowOtherLines((value) => !value)}
                    >
                      {showOtherLines ? "Hide other lines" : "Show other lines"}
                    </button>
                  </p>
                ) : null}
                {discoverySheet ? (
                  <div className={canAdd ? "pt-2" : undefined}>
                    <AddStopsSheet label="Add lines" showTrigger={canAdd}>
                      <div className="shrink-0">{editorMap}</div>
                      {networkList}
                    </AddStopsSheet>
                  </div>
                ) : null}
              </>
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
