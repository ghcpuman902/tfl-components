"use client"

import {
  Fragment,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type DOMAttributes,
  type ReactNode,
  type Ref,
} from "react"
import { PencilIcon, PlusIcon } from "lucide-react"
import { BusEditor } from "@/components/board/customise/bus-editor"
import {
  DragGrip,
  GRIP_SLOT,
  PRESS_SURFACE,
  useDragOrder,
} from "@/components/board/customise/drag-order"
import {
  CycleEditor,
  RiverEditor,
} from "@/components/board/customise/editors"
import { TrainsEditor } from "@/components/board/customise/trains-editor"
import { KeptStopText } from "@/components/board/customise/kept-stop-name"
import { useKeptStopName } from "@/components/board/customise/use-kept-stop-name"
import type { StationLabelFormatResult } from "@/lib/tfl/station-typography"
import { StatusEditor } from "@/components/board/customise/status-editor"
import {
  ICON_BUTTON,
  PanelMenu,
  PanelRoundel,
  SectionHeading,
  SoloLine,
  StatusDots,
  lineName,
  panelSummary,
  statusOnBoard,
} from "@/components/board/customise/parts"
import { DisplayRows, PanelBody } from "@/components/board/customise/sections"
import type { CustomiseController } from "@/components/board/customise/types"
import {
  useBusStops,
} from "@/components/board/customise/use-bus-stops"
import { useCycleDocks } from "@/components/board/customise/use-cycle-docks"
import { useRiverMapPiers } from "@/components/board/customise/use-editor-map-points"
import { busStopDisplayName, tidyDisplayName } from "@/lib/tfl/display-name"
import { RouteChipColumn } from "@/components/home/route-chip-column"
import { StopLetterBadge } from "@/components/tfl/arrivals/stop-letter-badge"
import { StationName } from "@/components/tfl/station-name"
import { LineBadge } from "@/components/tfl/brand/line-badge"
import {
  CUSTOMISE_PANEL_LABEL,
  canHidePanel,
  layoutSections,
  onBoardPanels,
} from "@/lib/tfl/board-customise"
import type { BoardPanelKind } from "@/lib/tfl/board-panels"
import { routesOf } from "@/lib/tfl/customise-selection"
import { cn } from "@/lib/utils"

const SUB = "flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground"

/** Trains: the station, then its line chips in board order. */
const TrainsSummary = ({ api }: { api: CustomiseController }) => {
  const ids =
    api.railLines.length > 0
      ? api.railLines
      : api.servingLines.map((line) => line.lineId)
  const stationOf = (id: string) =>
    api.stations.find((item) => item.id === id || item.aliasIds.includes(id))
  /** A station's own, hub and member ids: its name is the one its rows painted. */
  const idsOf = (id: string | null | undefined) => {
    if (!id) return []
    const station = stationOf(id)
    return [id, ...(station ? [station.id, ...station.aliasIds] : [])]
  }
  // Every chosen station, in board order (the first, then the rest).
  const names = [
    { ids: idsOf(api.boardStopId), name: tidyDisplayName(api.stationName) },
    ...api.moreStopIds.flatMap((id) => {
      const station = stationOf(id)
      return station ? [{ ids: idsOf(id), name: tidyDisplayName(station.name) }] : []
    }),
  ]
  return (
    <>
      <span className={SUB}>
        <span className="text-pretty">
          {names.map(({ ids: stationIds, name }, index) => (
            <Fragment key={`${stationIds[0] ?? name}-${index}`}>
              {index > 0 ? ", " : null}
              <KeptStopText ids={stationIds} name={name} />
            </Fragment>
          ))}
        </span>
      </span>
      {ids.length > 0 ? (
        <span className="flex flex-wrap gap-1">
          {ids.map((id) => (
            <LineBadge key={id} lineId={id} name={lineName(id)} />
          ))}
        </span>
      ) : null}
    </>
  )
}

/** Cycle hire: the docks' names, in board order. */
const CycleSummary = ({ api }: { api: CustomiseController }) => {
  const { docks, ready } = useCycleDocks(api.cycleDocks)
  const names = docks.flatMap((dock) => (dock ? [tidyDisplayName(dock.name)] : []))
  return (
    <span className={SUB}>
      <span className="min-w-0 text-pretty">
        {ready && names.length > 0 ? names.join(", ") : " "}
      </span>
    </span>
  )
}

/** River boats: the chosen piers' names, in board order (the catalogue is read once, on this device). */
const RiverSummary = ({ api }: { api: CustomiseController }) => {
  const { piers, ready } = useRiverMapPiers()
  const names = api.riverStops.flatMap((id) => {
    const pier = piers.find((item) => item.id === id)
    return pier ? [{ id, name: tidyDisplayName(pier.name) }] : []
  })
  return (
    <span className={SUB}>
      <span className="min-w-0 text-pretty">
        {ready && names.length > 0
          ? names.map(({ id, name }, index) => (
              <Fragment key={id}>
                {index > 0 ? ", " : null}
                <KeptStopText ids={[id]} name={name} />
              </Fragment>
            ))
          : " "}
      </span>
    </span>
  )
}

/**
 * Room beside the stop-letter badges, so the name can wrap before abbreviating
 * at full size, the same way search result names do.
 */
const useNameRoom = () => {
  const ref = useRef<HTMLSpanElement>(null)
  const [room, setRoom] = useState<number>()
  useLayoutEffect(() => {
    const row = ref.current?.parentElement
    if (!row) return
    const measure = () => {
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0
      const siblings = [...row.children].filter(
        (child) => child !== ref.current
      )
      const taken = siblings.reduce(
        (sum, child) => sum + child.getBoundingClientRect().width + gap,
        0
      )
      setRoom(Math.max(0, Math.floor(row.clientWidth - taken)))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(row)
    return () => observer.disconnect()
  }, [])
  return { ref, room }
}

const BusesStopName = ({ id, name }: { id: string; name: string }) => {
  const { ref, room } = useNameRoom()
  // The stop's one name: what its rows painted, else this fit (the search row's rule), kept for them.
  const { kept, keep } = useKeptStopName([id])
  const onFormat = useCallback(
    (result: StationLabelFormatResult) => {
      ref.current?.setAttribute("data-search-painted", result.lines.join(" ").replace(/\s+/g, " ").trim())
      if (!kept && room !== undefined) keep(name, result)
    },
    [kept, keep, name, ref, room]
  )
  useLayoutEffect(() => {
    const slot = ref.current
    if (!slot) return
    slot.style.width = ""
    const frame = requestAnimationFrame(() => {
      if (room === undefined) return
      const widest = Math.ceil(widestPaintedLine(slot))
      if (widest > 0 && widest < room) slot.style.width = `${widest + 1}px`
    })
    return () => cancelAnimationFrame(frame)
  }, [name, room, ref, kept?.text])
  return (
    <span ref={ref} data-stop-name={id} className="min-w-0 flex-initial" aria-hidden>
      <StationName
        name={name.replace(/\s+/g, " ")}
        layout={kept ? "fixed" : "auto"}
        lines={kept ? [kept.text] : undefined}
        fitBeforePaint
        maxWidth={room}
        maxLines={2}
        allowAbbreviation
        allowScaleDown={false}
        nowrap={false}
        onFormat={onFormat}
      />
    </span>
  )
}

const widestPaintedLine = (el: HTMLElement) => {
  const left = el.getBoundingClientRect().left
  let widest = 0
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node as Text
      if (!text.textContent?.trim()) return
      const range = document.createRange()
      range.selectNodeContents(text)
      for (const rect of range.getClientRects()) {
        if (rect.width > 0.5) widest = Math.max(widest, rect.right - left)
      }
      return
    }
    for (const child of node.childNodes) walk(child)
  }
  walk(el)
  return widest
}

/** Buses: the stops' names with a letter per stop. Chips sit in BusesChips. */
const BusesSummary = ({ api }: { api: CustomiseController }) => {
  const { stops, ready } = useBusStops(api.busStops)
  // Keep the name line's height while the stops are read.
  if (!ready) return <span className={SUB}>{" "}</span>
  return (
    <span className="flex min-w-0 w-full flex-col text-sm text-muted-foreground">
      {stops.map((stop) => stop ? (
        <span key={stop.id} className="flex min-w-0 w-full items-center gap-1.5" aria-label={`${busStopDisplayName(stop.name)}${stop.letter ? `, stop ${stop.letter}` : ""}`}>
          <BusesStopName id={stop.id} name={busStopDisplayName(stop.name)} />
          {stop.letter ? <StopLetterBadge letter={stop.letter} size="sm" className="shrink-0" /> : null}
        </span>
      ) : null)}
    </span>
  )
}

/** Route chips for the Buses row, indented like the Trains text column. */
const BusesChips = ({ api }: { api: CustomiseController }) => {
  const { stops, routes, ready } = useBusStops(api.busStops)
  const shown = routes.filter((route) =>
    stops.some(
      (stop) =>
        stop?.routes.includes(route) &&
        (routesOf(api.busStopRoutes, stop.id)?.includes(route) ?? true)
    )
  )
  if (!ready) return <span aria-hidden className="mt-1 block h-5" />
  if (shown.length === 0) return null
  return (
    <RouteChipColumn
      routes={shown.length > 6 ? [...shown.slice(0, 6), `+${shown.length - 6}`] : shown}
      className="mt-1 w-full justify-start"
    />
  )
}

const RowSummary = ({
  api,
  kind,
  off,
}: {
  api: CustomiseController
  kind: BoardPanelKind
  off: boolean
}) => {
  const ready = api.panelTarget(kind) === "ready"
  if (!off && ready && kind === "rail") return <TrainsSummary api={api} />
  if (!off && ready && kind === "bus" && api.busStops.length > 0)
    return <BusesSummary api={api} />
  if (!off && ready && kind === "cycle" && api.cycleDocks.length > 0)
    return <CycleSummary api={api} />
  if (!off && ready && kind === "river" && api.riverStops.length > 0)
    return <RiverSummary api={api} />
  if (!off && kind === "status")
    return (
      <span className="block">
        <StatusDots lines={statusOnBoard(api)} />
      </span>
    )
  const summary = panelSummary(api, kind, { hiddenRow: off })
  return summary ? (
    <span className={SUB}>
      <span className="min-w-0 text-pretty">{summary}</span>
    </span>
  ) : null
}

/**
 * One part: roundel · name and what it shows · pencil · ⋯. Tap the row or
 * the pencil to open its editor; hold the row to drag it. A part off the
 * board is the same row, dragged up into the list or put back with +.
 */
const PartRow = ({
  api,
  kind,
  rowRef,
  press,
  grip,
  motion,
  off = false,
  move,
}: {
  api: CustomiseController
  kind: BoardPanelKind
  rowRef?: Ref<HTMLLIElement>
  press?: DOMAttributes<HTMLDivElement>
  grip?: ReactNode
  motion?: { className?: string; style?: CSSProperties }
  off?: boolean
  move?: { index: number; count: number; onPlace: (index: number) => void }
}) => {
  const label = CUSTOMISE_PANEL_LABEL[kind]
  return (
    <li
      ref={rowRef}
      className={cn(
        "border-b border-border last:border-b-0",
        motion?.className
      )}
      style={motion?.style}
      data-panel={kind}
    >
      <div className={cn("flex items-start", PRESS_SURFACE)} {...press}>
        {grip ?? <span aria-hidden className={GRIP_SLOT} />}
        <div className="min-w-0 flex-1">
          <div className="flex items-start">
            <button
              type="button"
              className={cn(
                "flex min-h-12 min-w-0 flex-1 items-center gap-2 py-1 text-left",
                off && "text-muted-foreground"
              )}
              onClick={() => api.openEditor(kind)}
            >
              <PanelRoundel kind={kind} />
              <span className="min-w-0 flex-1">
                <span data-part-title className="block text-sm font-medium">
                  {label}
                  {api.layout.solo === kind ? " · only this" : ""}
                </span>
              </span>
            </button>
            {off ? (
              <button
                type="button"
                aria-label={`Add ${label} to the board`}
                className={ICON_BUTTON}
                onClick={() => api.setPanelOn(kind, true)}
              >
                <PlusIcon className="size-5" aria-hidden />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  aria-label={`Edit ${label}`}
                  className={ICON_BUTTON}
                  onClick={() => api.openEditor(kind)}
                >
                  <PencilIcon className="size-5" aria-hidden />
                </button>
                <PanelMenu api={api} kind={kind} takeOff move={move} />
              </>
            )}
          </div>
          {/* The summary tucks up under the title's 48px tap target, so the title sits 4px above it and
              the row keeps an even 14px above the title and below the summary. It lets taps through to
              the title and pencil it overlaps; with no summary it collapses and the row stays 48px. */}
          <div
            data-part-summary
            className="pointer-events-none ml-6 -mt-2.5 min-w-0 pb-3.5 empty:hidden"
          >
            <RowSummary api={api} kind={kind} off={off} />
            {!off && kind === "bus" && api.busStops.length > 0 ? (
              <BusesChips api={api} />
            ) : null}
          </div>
        </div>
      </div>
    </li>
  )
}

/** On the board (drag to reorder), then Off the board (drag here; drag up or + to add back). */
const BoardParts = ({ api }: { api: CustomiseController }) => {
  const on = onBoardPanels(api.layout)
  const off = layoutSections(api.layout).off
  const dropRef = useRef<HTMLDivElement | null>(null)
  const place = (kind: string, index: number) =>
    api.placeOnBoard(kind as BoardPanelKind, index)
  const { listRef, addRef, row, press, grip, rowMotion, dropping, gap } =
    useDragOrder<HTMLUListElement>({
      ids: on.map((panel) => panel.kind),
      onPlace: place,
      dropZone: {
        ref: dropRef,
        canDrop: (kind) => canHidePanel(api.layout, kind as BoardPanelKind),
        onDrop: (kind) => api.setPanelOn(kind as BoardPanelKind, false),
      },
      // Off rows drag straight up into the list; + still adds at the end.
      adding: { ids: off.map((panel) => panel.kind), onAdd: place },
    })
  // Same row, grip and press either side: Off differs only in its + and summary.
  const partRow = (kind: BoardPanelKind, isOff: boolean) => (
    <PartRow
      key={kind}
      api={api}
      kind={kind}
      rowRef={row(kind)}
      press={press(kind)}
      grip={
        <DragGrip
          name={CUSTOMISE_PANEL_LABEL[kind]}
          {...grip(kind)}
          className="pointer-coarse:w-0"
        />
      }
      motion={rowMotion(kind)}
      off={isOff}
      move={isOff ? undefined : { index: on.findIndex((panel) => panel.kind === kind), count: on.length, onPlace: (index) => place(kind, index) }}
    />
  )
  return (
    <>
      <section aria-labelledby="customise-r-on" className="space-y-1">
        <SectionHeading id="customise-r-on">On the board</SectionHeading>
        <ul
          ref={listRef}
          className="relative border-y border-border"
          style={gap ? { paddingBottom: gap } : undefined}
        >
          {on.map(({ kind }) => partRow(kind, false))}
        </ul>
      </section>
      <section aria-labelledby="customise-r-off" className="space-y-1 pt-3">
        <SectionHeading id="customise-r-off">Off the board</SectionHeading>
        <div
          ref={dropRef}
          className={cn(
            "mb-0! border border-dashed border-foreground/40 px-3 py-2 text-sm text-muted-foreground",
            dropping && "bg-muted text-foreground"
          )}
        >
          Drag a part here to take it off the board
        </div>
        {off.length > 0 ? (
          <ul
            ref={addRef}
            aria-label="Off the board"
            className="border-b border-border"
          >
            {off.map(({ kind }) => partRow(kind, true))}
          </ul>
        ) : null}
      </section>
    </>
  )
}

/**
 * R: the parts on the board as one list, the parts off it, and Display, in a
 * full page with Done. A part's editor is its own page, opening on a search.
 */
export const CustomiseVariantR = ({ api }: { api: CustomiseController }) => {
  if (api.editing === "rail") return <TrainsEditor api={api} />
  if (api.editing === "bus") return <BusEditor api={api} />
  if (api.editing === "cycle") return <CycleEditor api={api} />
  if (api.editing === "river") return <RiverEditor api={api} />
  if (api.editing === "status") return <StatusEditor api={api} />
  if (api.editing) return <PanelBody api={api} kind={api.editing} />
  return (
    <>
      {api.layout.solo ? <SoloLine api={api} /> : null}
      <BoardParts api={api} />
      <section aria-label="Display" className="space-y-1">
        <SectionHeading>Display</SectionHeading>
        <DisplayRows api={api} />
      </section>
    </>
  )
}
