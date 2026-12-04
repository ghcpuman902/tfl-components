"use client"

import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { PlusIcon, XIcon } from "lucide-react"
import { ExplorerPointMapLazy } from "@/components/explorer/explorer-point-map-lazy"
import type { ExplorerPointMapLazyProps } from "@/components/explorer/explorer-point-map-lazy"
import { useEditorMapSlot } from "@/components/board/customise/editor-sheet"
import { ICON_BUTTON } from "@/components/board/customise/parts"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import {
  lngLatBoundsOfPoints,
  pointsOutsideView,
} from "@/lib/tfl/customise-editor-map"
import { busStopDisplayName, shortStationName, tidyDisplayName } from "@/lib/tfl/display-name"
import { distanceMeters } from "@/lib/tfl/geo"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"
import { getSearchNames, getServerSearchNames, searchNameKey, subscribeSearchNames } from "@/components/board/customise/search-name-store"

type Bounds = { west: number; east: number; south: number; north: number }

// One function for every render: a new one would make the map rebuild its pins.
const tidyPointLabel = (point: ExplorerPoint) => shortStationName(point.name)

/** Two stops this close with the same name (the two sides of a road) share one label. */
const SHARED_LABEL_METRES = 250

/** Pins whose label repeats a nearby pin's name: drawn, but not labelled twice. */
const repeatedLabelIds = (points: readonly ExplorerPoint[]) => {
  const labelled: { name: string; lat: number; lon: number }[] = []
  const repeated = new Set<string>()
  for (const point of points) {
    if (point.lat == null || point.lon == null) continue
    const name = tidyDisplayName(point.name)
    const near = labelled.some(
      (other) =>
        other.name === name &&
        distanceMeters(other.lat, other.lon, point.lat!, point.lon!) <
          SHARED_LABEL_METRES
    )
    if (near) repeated.add(point.id)
    else labelled.push({ name, lat: point.lat, lon: point.lon })
  }
  return repeated
}

const boundsKey = (box: Bounds | undefined) =>
  box ? `${box.west},${box.east},${box.south},${box.north}` : ""

/** A clicked pin: what it is, and Add or Remove. The row in the list toggles instead. */
export const PinPreview = ({
  name,
  chosen,
  removable = true,
  onToggle,
  onClose,
  children,
}: {
  name: string
  chosen: boolean
  /** False: a chosen item that must stay (the Board's only station) shows no button, only its chosen state. */
  removable?: boolean
  onToggle: () => void
  onClose: () => void
  children: ReactNode
}) => (
  <div
    role="group"
    aria-label={name}
    data-pin-preview
    onPointerDown={(event) => event.stopPropagation()}
    onPointerUp={(event) => event.stopPropagation()}
    onTouchEnd={(event) => event.stopPropagation()}
    onClick={(event) => event.stopPropagation()}
    className="absolute inset-x-3 bottom-10 z-10 max-h-[70%] overflow-y-auto rounded-none border border-border bg-background p-3 shadow-md"
  >
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">{children}</div>
      <button
        type="button"
        aria-label="Close preview"
        className={cn(ICON_BUTTON, "-mt-2 -mr-2")}
        onClick={onClose}
      >
        <XIcon className="size-5" aria-hidden />
      </button>
    </div>
    {chosen && !removable ? null : (
      <Button
        type="button"
        size="lg"
        variant={chosen ? "outline" : "default"}
        // The card and its button stay square (Mangle, point 4); only the row-end marks are round.
        className="mt-3 min-h-11 w-full rounded-none"
        // After Add the card closes (the pin shows it is chosen); Remove only shows when that pin is tapped again.
        onClick={() => {
          onToggle()
          if (!chosen) onClose()
        }}
      >
        {!chosen ? <PlusIcon className="size-4" aria-hidden /> : null}
        {chosen ? "Remove" : "Add"}
      </Button>
    )}
  </div>
)

/**
 * In-page map for a Customise editor. Reuses the explorer / search
 * map, including dock pins and station-circle pier markers. The search
 * field stays above it and does not open this map as an overlay.
 */
export const CustomiseEditorMap = ({
  className,
  onViewChange,
  onSelect,
  preview,
  flyToBounds,
  ...props
}: ExplorerPointMapLazyProps & {
  /** The clicked pin's card, over the bottom of the map. */
  preview?: ReactNode
}) => {
  // The camera's centre as "lat,lon", for tests; nothing is drawn from it.
  const [center, setCenter] = useState<string>()
  const [zoomText, setZoomText] = useState<string>()
  const [view, setView] = useState<Bounds>()
  // A clicked pin: the camera centres on it, and its card closes and opens again (a new one per pin).
  const [centre, setCentre] = useState<{ lat: number; lon: number; key: number }>()
  const [cardKey, setCardKey] = useState("")
  const mapWrapper = useRef<HTMLDivElement>(null)
  const fitPadding = useRef(props.fitPadding)
  useLayoutEffect(() => { fitPadding.current = props.fitPadding })
  const [paddedCentre, setPaddedCentre] = useState<{ lat: number; lon: number; key: number; padding: { top: number; right: number; bottom: number; left: number } }>()
  useLayoutEffect(() => {
    if (!centre) return
    const wrapper = mapWrapper.current
    const card = wrapper?.querySelector<HTMLElement>("[data-pin-preview]")
    const panel = wrapper?.closest("[data-editor-map-slot]")?.querySelector("[data-editor-discovery-panel]")
    const base = typeof fitPadding.current === "number"
      ? { top: fitPadding.current, right: fitPadding.current, bottom: fitPadding.current, left: fitPadding.current }
      : fitPadding.current ?? { top: 0, right: 0, bottom: 0, left: 0 }
    const bottom = wrapper && card ? Math.max(base.bottom, wrapper.offsetHeight - card.offsetTop + 12) : base.bottom
    const top = wrapper && panel ? Math.max(base.top, panel.getBoundingClientRect().bottom - wrapper.getBoundingClientRect().top + 12) : base.top
    setPaddedCentre({ ...centre, padding: { ...base, top, bottom } })
  }, [centre])
  // "Outside the map" tapped: that box, until the editor asks for another.
  const [shown, setShown] = useState<{
    box: Bounds
    key: number
    over: string
  }>()
  const asked = boundsKey(flyToBounds)
  const outside =
    props.selectedIds && view
      ? pointsOutsideView(props.points, props.selectedIds, view)
      : []
  const showAll = () => {
    const box = lngLatBoundsOfPoints(
      props.points.filter((point) => props.selectedIds?.has(point.id))
    )
    if (box)
      setShown((last) => ({ box, key: (last?.key ?? 0) + 1, over: asked }))
  }
  // In the two-column modal the map fills the right half at full height,
  // under the search panel; the pin card stays below that panel.
  const repeatedKey = [...repeatedLabelIds(props.points)].join(",")
  const searchNames = useSyncExternalStore(subscribeSearchNames, getSearchNames, getServerSearchNames)
  // Stable while the repeats are the same, so the map does not rebuild its pins.
  const pointLabel = useMemo(() => {
    if (!repeatedKey && searchNames.byId.size === 0) return tidyPointLabel
    const repeated = new Set(repeatedKey.split(","))
    return (point: ExplorerPoint) => {
      if (repeated.has(point.id)) return ""
      const name = shortStationName(point.name)
      const painted = searchNames.byId.get(point.id) ?? searchNames.byName.get(searchNameKey(point.name))
      if (painted === undefined) return name
      return painted || busStopDisplayName(point.name)
    }
  }, [repeatedKey, searchNames])
  const slot = useEditorMapSlot()
  const height = slot
    ? "h-full min-h-0"
    : "h-[40svh] min-h-[40svh] md:h-[min(52dvh,520px)] md:min-h-[min(52dvh,520px)]"
  const map = (
    <div
      ref={mapWrapper}
      data-customise-editor-map
      // One finger pans the map; the phone sheet must not take the drag as a swipe to close.
      data-base-ui-swipe-ignore
      data-map-center={center}
      data-map-zoom={zoomText}
      data-map-bounds={
        view
          ? [view.west, view.south, view.east, view.north]
              .map((n) => n.toFixed(5))
              .join(",")
          : undefined
      }
      className={cn(
        slot
          ? "h-full [&_[data-pin-preview]]:max-h-[34%]"
          : "h-[40svh] md:h-[min(52dvh,520px)]",
        "relative w-full overflow-hidden rounded-none [&>div]:rounded-none"
      )}
    >
      {props.points.map((point) => (
        <span key={point.id} hidden data-map-label-id={point.id} data-map-label-name={point.name} data-map-label-text={pointLabel(point)} />
      ))}
      <ExplorerPointMapLazy
        cooperativeGestures={false}
        followSelected={false}
        collapseAttribution
        // Bottom right, above the (i) credit: the field over the map keeps its full width.
        zoomControlsAt="bottom-right"
        pointLabel={pointLabel}
        className={cn(height, "w-full rounded-none", className)}
        onViewChange={(next) => {
          setCenter(
            `${next.center.lat.toFixed(5)},${next.center.lon.toFixed(5)}`
          )
          setZoomText(next.zoom.toFixed(3))
          setView(next.bounds)
          onViewChange?.(next)
        }}
        centerOn={paddedCentre}
        onSelect={(point) => {
          onSelect(point)
          setCardKey(point.id)
          if (point.lat != null && point.lon != null)
            setCentre((last) => ({
              lat: point.lat!,
              lon: point.lon!,
              key: (last?.key ?? 0) + 1,
            }))
        }}
        flyToBounds={shown && shown.over === asked ? shown.box : flyToBounds}
        flyToKey={shown?.key ?? 0}
        {...props}
      />
      {outside.length > 0 && slot ? (
        <Button
          type="button"
          variant="outline"
          size="lg"
          data-outside-note
          // The search panel holds the top of the map in the two-column modal.
          className="absolute bottom-3 left-3 z-10 min-h-11 dark:bg-background"
          onClick={showAll}
        >
          {outside.length} more selected outside the map
        </Button>
      ) : null}
      {preview ? (
        // Keyed by the pin: the last card is gone at once and the next one fades in as the map centres.
        <div
          key={cardKey}
          data-pin-card-swap
          className="pointer-events-none absolute inset-0 z-10 animate-in fade-in-0 slide-in-from-bottom-2 duration-200 *:pointer-events-auto motion-reduce:animate-none"
          style={{ animationDelay: "140ms", animationFillMode: "both" }}
        >
          {preview}
        </div>
      ) : null}
    </div>
  )
  if (slot) return createPortal(map, slot)
  // Above a list (phone sheet, narrow modal) the note sits under the map, so it covers no labels.
  return (
    <>
      {map}
      {outside.length > 0 ? (
        <div className="px-4 pt-2">
          <Button
            type="button"
            variant="outline"
            size="lg"
            data-outside-note
            className="min-h-11 w-full dark:bg-background"
            onClick={showAll}
          >
            {outside.length} more selected outside the map
          </Button>
        </div>
      ) : null}
    </>
  )
}
