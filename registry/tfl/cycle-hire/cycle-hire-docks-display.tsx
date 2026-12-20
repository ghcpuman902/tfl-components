"use client"

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react"
import { Play } from "lucide-react"
import { cn } from "@/lib/utils"
import { StationName, StationNameTitle } from "@/components/tfl/station-name"
import { TfLRoundel } from "@/components/tfl/brand/tfl-roundel"
import type { CycleHireDock } from "@/lib/tfl/cycle-hire-types"
import {
  buildCycleHireDisplayPages,
  cycleHireDisplayPageId,
  normalizeCycleHireDisplayTiles,
  refreshCycleHireDisplayPage,
} from "@/lib/tfl/cycle-hire-display"
import type { DisplayBehaviour } from "@/lib/tfl/unattended-sequence"
import { INTERACTIVE_IDLE_RETURN_MS } from "@/lib/tfl/interactive-idle-return"
import { useInteractiveIdleReturn } from "@/hooks/use-interactive-idle-return"
import { useUnattendedSequence } from "@/hooks/use-unattended-sequence"
import { useCycleHireDocksData } from "@/components/tfl/cycle-hire/cycle-hire-docks-context"
import { getDockCounts } from "@/components/tfl/cycle-hire/cycle-hire-dock-marker"
import { CycleHireEBikeLine } from "@/components/tfl/cycle-hire/cycle-hire-ebike-line"
import {
  pickCycleHireEBikes,
  type CycleHireDockEBikeMap,
  type DockEBikePicks,
  type EBikeNumberDigits,
} from "@/lib/tfl/cycle-hire-ebike-picks"

export type { EBikeNumberDigits }
import {
  cycleHireBikeFillClass,
  cycleHireBikeTextClass,
  cycleHireBrokenFillClass,
  cycleHireBrokenTextClass,
  cycleHireEbikeFillClass,
  cycleHireEbikeTextClass,
} from "@/components/tfl/cycle-hire/cycle-hire-colours"

const BOARD_RHYTHM_VARS = {
  "--arrivals-unit": "0.5rem",
  "--arrivals-row": "calc(var(--arrivals-unit) * 6)",
} as CSSProperties

const TILE_CLASS =
  "relative box-border h-[var(--arrivals-row)] min-h-[var(--arrivals-row)] max-h-[var(--arrivals-row)] min-w-0 shrink-0 overflow-clip"

const ROW_RULE_CLASS =
  "after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-border/60"

const TITLE_CLASS =
  "tfl-title [font-synthesis:none] [font-weight:var(--tfl-title-weight,400)] [letter-spacing:var(--tfl-title-tracking,0)]"

const ROUNDEL_CLASS = "size-[var(--arrivals-row)] shrink-0"

/** Matches @[36rem] container breakpoint and column tracks for e-bike fitting. */
const WIDE_CONTAINER_PX = 576
const WIDE_LEFT_COL_PX = 296
const NARROW_RIGHT_COL_PX = 108
const NARROW_COL_GAP_PX = 12
/** Roundel width (48px) + gap-x-3 (12px) on a single-dock roundel tile. */
const SINGLE_DOCK_ROUNDEL_INSET_PX = 60

const leftColumnWidthFor = (
  containerWidth: number | undefined,
  singleRoundel: boolean
): number | undefined => {
  if (containerWidth === undefined) return undefined
  if (containerWidth >= WIDE_CONTAINER_PX) {
    return WIDE_LEFT_COL_PX
  }
  const roundel = singleRoundel ? SINGLE_DOCK_ROUNDEL_INSET_PX : 0
  return Math.max(
    1,
    containerWidth - NARROW_RIGHT_COL_PX - NARROW_COL_GAP_PX - roundel
  )
}

const NO_PICKS: Readonly<Record<string, DockEBikePicks>> = {}

const useContainerWidth = (enabled: boolean) => {
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  const [width, setWidth] = useState<number | undefined>(undefined)

  useEffect(() => {
    if (!enabled || !node) return
    const update = () => {
      const next = Math.floor(node.getBoundingClientRect().width)
      if (next > 0) {
        setWidth((current) => (current === next ? current : next))
      }
    }
    update()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [enabled, node])

  return { rootRef: setNode, width }
}

/**
 * Picks for the docks on show, remembered across refreshes so a bike number
 * a commuter has memorised does not jump. Only shown docks count towards
 * suffix clashes.
 */
const useEBikePicks = (
  eBikes: CycleHireDockEBikeMap | undefined,
  docks: readonly CycleHireDock[],
  rowWidthPx: number | undefined,
  numberDigits: EBikeNumberDigits
) => {
  const dockKey = docks.map((dock) => dock.id).join("|")
  const shown = useMemo(() => {
    if (!eBikes) return undefined
    const ids = new Set(dockKey.split("|"))
    return Object.fromEntries(
      Object.entries(eBikes).filter(([dockId]) => ids.has(dockId))
    )
  }, [eBikes, dockKey])
  const [state, setState] = useState(() => ({
    input: shown,
    rowWidthPx,
    numberDigits,
    result: pickCycleHireEBikes(shown ?? {}, {}, { rowWidthPx, numberDigits }),
  }))
  if (
    state.input !== shown ||
    state.rowWidthPx !== rowWidthPx ||
    state.numberDigits !== numberDigits
  ) {
    const next = {
      input: shown,
      rowWidthPx,
      numberDigits,
      result: pickCycleHireEBikes(shown ?? {}, state.result.memory, {
        rowWidthPx,
        numberDigits,
      }),
    }
    setState(next)
    return next.result.docks
  }
  return shown ? state.result.docks : NO_PICKS
}

type TileProps = {
  dock: CycleHireDock
  className?: string
  showBroken?: boolean
  eBikePicks?: DockEBikePicks
  eBikePrefixClassName?: string
}

type SlotKind = "standard" | "eBike" | "empty" | "broken"

const buildOccupancySlots = (
  counts: ReturnType<typeof getDockCounts>,
  showBroken: boolean
): SlotKind[] => {
  const slots: SlotKind[] = []
  for (let index = 0; index < counts.eBikes; index += 1) {
    slots.push("eBike")
  }
  for (let index = 0; index < counts.standardBikes; index += 1) {
    slots.push("standard")
  }
  for (let index = 0; index < counts.emptyDocks; index += 1) {
    slots.push("empty")
  }
  if (showBroken) {
    for (let index = 0; index < counts.brokenDocks; index += 1) {
      slots.push("broken")
    }
  }
  return slots
}

const slotFillClass = (kind: SlotKind): string => {
  if (kind === "standard") return cycleHireBikeFillClass
  if (kind === "eBike") return cycleHireEbikeFillClass
  if (kind === "broken") return cycleHireBrokenFillClass
  return "bg-muted-foreground/25"
}

const Count = ({
  value,
  fullLabel,
  shortLabel,
  className,
}: {
  value: number
  fullLabel: string
  shortLabel: string
  className?: string
}) => (
  <span className={cn("whitespace-nowrap tabular-nums", className)}>
    {value}
    <span className="hidden @[36rem]:inline"> {fullLabel}</span>
    <span className="@[36rem]:hidden">{shortLabel}</span>
  </span>
)

const DockSlotBlocks = ({
  dock,
  showBroken,
  className,
}: {
  dock: CycleHireDock
  showBroken: boolean
  className?: string
}) => {
  const counts = getDockCounts(dock)
  const slots = buildOccupancySlots(counts, showBroken)

  if (slots.length === 0) {
    return (
      <div
        data-dock-slot-bar
        className={cn("bg-muted-foreground/15", className)}
        aria-hidden="true"
      />
    )
  }

  return (
    <div
      data-dock-slot-bar
      className={cn("flex gap-0.5 overflow-hidden", className)}
      aria-hidden="true"
    >
      {slots.map((kind, index) => (
        <span
          key={`${dock.id}-${kind}-${index}`}
          className={cn(
            "min-w-0 flex-1",
            dock.isLocked ? "bg-muted-foreground/20" : slotFillClass(kind)
          )}
        />
      ))}
    </div>
  )
}

export const CycleHireDockTile = ({
  dock,
  className,
  showBroken = false,
  eBikePicks,
  eBikePrefixClassName,
}: TileProps) => {
  const counts = getDockCounts(dock)
  const { standardBikes, eBikes, emptyDocks, brokenDocks, totalDocks } = counts
  const showBrokenCount = showBroken && brokenDocks > 0
  const ariaCounts = [
    `${eBikes} e-bikes`,
    `${standardBikes} bikes`,
    `${emptyDocks} spaces`,
    showBrokenCount ? `${brokenDocks} broken` : null,
  ]
    .filter(Boolean)
    .join(", ")
  const ariaStatus = dock.isLocked
    ? "locked"
    : totalDocks === 0
      ? "no docks reported"
      : ariaCounts
  return (
    <div
      data-dock-tile={dock.id}
      className={cn(TILE_CLASS, "@container", className)}
      aria-label={`${dock.name}: ${ariaStatus}${dock.isTemporary ? ", temporary" : ""}`}
    >
      <div className="grid h-full grid-cols-[minmax(0,1fr)_6.75rem] grid-rows-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 pt-1 pb-1.5 text-base @[36rem]:grid-cols-[18.5rem_minmax(0,1fr)] @[36rem]:gap-x-4">
      <div className="flex min-w-0 items-center gap-2" aria-hidden="true">
        <div className="min-w-0 flex-1">
          <StationName
            name={dock.name}
            layout="auto"
            maxLines={1}
            allowAbbreviation
            allowScaleDown
            className="leading-tight font-medium"
          />
        </div>
        {dock.isTemporary ? (
          <span className="shrink-0 text-xs font-normal text-muted-foreground">
            <span className="hidden @[36rem]:inline">Temporary</span>
            <span className="@[36rem]:hidden">Temp</span>
          </span>
        ) : null}
      </div>

      <div
        className={cn(
          "flex min-w-0 items-center justify-end font-semibold tabular-nums",
          !dock.isLocked && totalDocks > 0 && "gap-2 @[36rem]:gap-3"
        )}
        aria-hidden="true"
      >
        {dock.isLocked ? (
          <span className="text-destructive">Locked</span>
        ) : totalDocks === 0 ? (
          <span className="font-normal text-muted-foreground">
            No docks reported
          </span>
        ) : (
          <>
            <Count
              value={eBikes}
              fullLabel={eBikes === 1 ? "E-bike" : "E-bikes"}
              shortLabel="E"
              className={cycleHireEbikeTextClass}
            />
            <Count
              value={standardBikes}
              fullLabel={standardBikes === 1 ? "Bike" : "Bikes"}
              shortLabel="B"
              className={cycleHireBikeTextClass}
            />
            <Count
              value={emptyDocks}
              fullLabel={emptyDocks === 1 ? "Space" : "Spaces"}
              shortLabel="S"
              className="text-muted-foreground"
            />
            {showBrokenCount ? (
              <Count
                value={brokenDocks}
                fullLabel="Broken"
                shortLabel="X"
                className={cycleHireBrokenTextClass}
              />
            ) : null}
          </>
        )}
      </div>

      <CycleHireEBikeLine
        dockName={dock.name}
        picks={eBikePicks}
        prefixClassName={eBikePrefixClassName}
        className="flex h-5 min-w-0 items-center text-sm leading-none text-muted-foreground"
      />

      <div className="flex h-5 items-center" aria-hidden="true">
        <DockSlotBlocks
          dock={dock}
          showBroken={showBroken}
          className="h-1.5 w-full"
        />
      </div>
      </div>
    </div>
  )
}

const EmptyTile = ({ message, role }: { message?: string; role?: "alert" }) => (
  <div
    className={cn(
      TILE_CLASS,
      ROW_RULE_CLASS,
      "flex items-center truncate text-base text-muted-foreground"
    )}
    role={role}
  >
    {message ?? <span aria-hidden="true">—</span>}
  </div>
)

const Page = ({
  docks,
  rows,
  showBroken,
  eBikePicks,
  eBikePrefixClassName,
}: {
  docks: readonly CycleHireDock[]
  rows: number
  showBroken: boolean
  eBikePicks: Readonly<Record<string, DockEBikePicks>>
  eBikePrefixClassName?: string
}) => {
  const spare = Math.max(0, rows - docks.length)
  return (
    <div className="h-full">
      {docks.map((dock) => (
        <CycleHireDockTile
          key={dock.id}
          dock={dock}
          showBroken={showBroken}
          eBikePicks={eBikePicks[dock.id]}
          eBikePrefixClassName={eBikePrefixClassName}
        />
      ))}
      {Array.from({ length: spare }, (_, index) => (
        <EmptyTile key={`empty-${index}`} />
      ))}
    </div>
  )
}

const DisplayPager = ({
  pageIndex,
  pageCount,
  interactive,
  onPrevious,
  onNext,
}: {
  pageIndex: number
  pageCount: number
  interactive: boolean
  onPrevious?: () => void
  onNext?: () => void
}) => {
  if (pageCount <= 1) return null

  const atStart = pageIndex <= 0
  const atEnd = pageIndex >= pageCount - 1
  const dots = Array.from({ length: pageCount }, (_, index) => (
    <span
      key={index}
      className={cn(
        "size-1.5 rounded-full bg-current",
        index === pageIndex ? "opacity-100" : "opacity-40"
      )}
    />
  ))

  const controls = (
    <>
      <button
        type="button"
        aria-label="Previous dock page"
        disabled={atStart}
        onClick={onPrevious}
        className="relative inline-flex h-6 min-w-6 cursor-pointer items-center justify-center pr-1.5 pl-0 text-muted-foreground before:absolute before:inset-x-[-0.25rem] before:inset-y-[-0.5rem] before:content-[''] disabled:pointer-events-none disabled:cursor-default disabled:opacity-25"
      >
        <Play
          className="size-3 -scale-x-100 fill-current stroke-none"
          aria-hidden
        />
      </button>
      <span className="min-w-[2.75ch] text-center text-xs leading-none tabular-nums">
        <span aria-hidden="true">
          {pageIndex + 1}/{pageCount}
        </span>
        <span className="sr-only">
          Page {pageIndex + 1} of {pageCount}
        </span>
      </span>
      <button
        type="button"
        aria-label="Next dock page"
        disabled={atEnd}
        onClick={onNext}
        className="relative inline-flex h-6 min-w-6 cursor-pointer items-center justify-center pr-0 pl-1.5 text-muted-foreground before:absolute before:inset-x-[-0.25rem] before:inset-y-[-0.5rem] before:content-[''] disabled:pointer-events-none disabled:cursor-default disabled:opacity-25"
      >
        <Play className="size-3 fill-current stroke-none" aria-hidden />
      </button>
    </>
  )

  if (!interactive) {
    return (
      <div
        className="pointer-events-none absolute inset-y-0 right-0 flex items-center gap-1 text-muted-foreground opacity-50"
        aria-label={`Page ${pageIndex + 1} of ${pageCount}`}
      >
        {dots}
      </div>
    )
  }

  return (
    <>
      <div className="absolute inset-y-0 right-0 hidden items-center bg-linear-to-l from-background from-70% via-background to-transparent pl-6 text-muted-foreground [@media(hover:hover)]:flex">
        {controls}
      </div>
      <div
        className="pointer-events-none absolute inset-y-0 right-0 flex items-center gap-1 text-muted-foreground opacity-50 [@media(hover:hover)]:hidden"
        aria-hidden="true"
      >
        {dots}
      </div>
      <span className="sr-only [@media(hover:hover)]:hidden">
        Page {pageIndex + 1} of {pageCount}
      </span>
    </>
  )
}

const DisplayHeader = ({
  pageIndex,
  pageCount,
  interactive,
  onPrevious,
  onNext,
}: {
  pageIndex: number
  pageCount: number
  interactive: boolean
  onPrevious?: () => void
  onNext?: () => void
}) => (
  <div className={cn(TILE_CLASS, "flex min-w-0 items-center gap-x-3 text-3xl")}>
    <TfLRoundel variant="cycles" className={ROUNDEL_CLASS} aria-hidden />
    <h2
      className={cn(
        "m-0 flex h-full min-w-0 flex-1 items-center",
        TITLE_CLASS,
        pageCount > 1 && "pr-24"
      )}
      aria-label="Cycle hire docks"
    >
      <StationNameTitle name="Cycle hire docks" />
    </h2>
    <DisplayPager
      pageIndex={pageIndex}
      pageCount={pageCount}
      interactive={interactive}
      onPrevious={onPrevious}
      onNext={onNext}
    />
  </div>
)

const SingleDockRoundelTile = ({
  dock,
  showBroken,
  eBikePicks,
  eBikePrefixClassName,
}: {
  dock: CycleHireDock
  showBroken: boolean
  eBikePicks?: DockEBikePicks
  eBikePrefixClassName?: string
}) => {
  const counts = getDockCounts(dock)
  const { standardBikes, eBikes, emptyDocks, brokenDocks, totalDocks } = counts
  const showBrokenCount = showBroken && brokenDocks > 0

  return (
    <div
      data-dock-tile={dock.id}
      className={cn(TILE_CLASS, "@container")}
      aria-label={`${dock.name}: ${eBikes} e-bikes, ${standardBikes} bikes, ${emptyDocks} spaces${showBrokenCount ? `, ${brokenDocks} broken` : ""}`}
    >
      <div className="grid h-full grid-cols-[auto_minmax(0,1fr)_6.75rem] grid-rows-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 pt-1 pb-1.5 text-base @[36rem]:grid-cols-[auto_18.5rem_minmax(0,1fr)] @[36rem]:gap-x-4">
      <TfLRoundel
        variant="cycles"
        className={cn(ROUNDEL_CLASS, "row-span-2")}
        aria-hidden
      />
      <div className="flex min-w-0 items-center gap-2" aria-hidden="true">
        <div className="min-w-0 flex-1">
          <StationName
            name={dock.name}
            layout="auto"
            maxLines={1}
            allowAbbreviation
            allowScaleDown
            className="leading-tight font-medium"
          />
        </div>
        {dock.isTemporary ? (
          <span className="shrink-0 text-xs text-muted-foreground">
            Temporary
          </span>
        ) : null}
      </div>
      <div
        className={cn(
          "flex min-w-0 items-center justify-end font-semibold tabular-nums",
          !dock.isLocked && totalDocks > 0 && "gap-2 @[36rem]:gap-3"
        )}
        aria-hidden="true"
      >
        {dock.isLocked ? (
          <span className="text-destructive">Locked</span>
        ) : totalDocks === 0 ? (
          <span className="font-normal text-muted-foreground">
            No docks reported
          </span>
        ) : (
          <>
            <Count
              value={eBikes}
              fullLabel={eBikes === 1 ? "E-bike" : "E-bikes"}
              shortLabel="E"
              className={cycleHireEbikeTextClass}
            />
            <Count
              value={standardBikes}
              fullLabel={standardBikes === 1 ? "Bike" : "Bikes"}
              shortLabel="B"
              className={cycleHireBikeTextClass}
            />
            <Count
              value={emptyDocks}
              fullLabel={emptyDocks === 1 ? "Space" : "Spaces"}
              shortLabel="S"
              className="text-muted-foreground"
            />
            {showBrokenCount ? (
              <Count
                value={brokenDocks}
                fullLabel="Broken"
                shortLabel="X"
                className={cycleHireBrokenTextClass}
              />
            ) : null}
          </>
        )}
      </div>
      <CycleHireEBikeLine
        dockName={dock.name}
        picks={eBikePicks}
        prefixClassName={eBikePrefixClassName}
        className="flex h-5 min-w-0 items-center text-sm leading-none text-muted-foreground"
      />
      <div className="flex h-5 items-center" aria-hidden="true">
        <DockSlotBlocks
          dock={dock}
          showBroken={showBroken}
          className="h-1.5 w-full"
        />
      </div>
      </div>
    </div>
  )
}

const SingleDockStackedTile = ({
  dock,
  showBroken,
}: {
  dock: CycleHireDock
  showBroken: boolean
}) => {
  const counts = getDockCounts(dock)
  const { standardBikes, eBikes, emptyDocks, brokenDocks, totalDocks } = counts
  const showBrokenCount = showBroken && brokenDocks > 0

  return (
    <div
      className={cn(TILE_CLASS, "grid grid-rows-3 text-[0.6875rem]")}
      aria-label={`${dock.name}: ${eBikes} e-bikes, ${standardBikes} bikes, ${emptyDocks} spaces${showBrokenCount ? `, ${brokenDocks} broken` : ""}`}
    >
      <div className="flex min-w-0 items-center" aria-hidden="true">
        <StationName
          name={dock.name}
          layout="auto"
          maxLines={1}
          allowAbbreviation
          allowScaleDown
          className="font-medium"
        />
      </div>
      <DockSlotBlocks dock={dock} showBroken={showBroken} className="w-full" />
      <div
        className="flex items-center justify-between gap-3 font-medium tracking-wide uppercase"
        aria-hidden="true"
      >
        {dock.isLocked ? (
          <span className="text-destructive">Locked</span>
        ) : totalDocks === 0 ? (
          <span className="text-muted-foreground">No docks reported</span>
        ) : (
          <>
            <span className="flex items-center gap-3">
              <span className={cn("tabular-nums", cycleHireEbikeTextClass)}>
                {eBikes} {eBikes === 1 ? "E-bike" : "E-bikes"}
              </span>
              <span className={cn("tabular-nums", cycleHireBikeTextClass)}>
                {standardBikes} {standardBikes === 1 ? "Bike" : "Bikes"}
              </span>
            </span>
            <span className="flex items-center gap-3 text-muted-foreground">
              {showBrokenCount ? (
                <span className={cn("tabular-nums", cycleHireBrokenTextClass)}>
                  {brokenDocks} Broken
                </span>
              ) : null}
              <span className="tabular-nums">
                {emptyDocks} {emptyDocks === 1 ? "Space" : "Spaces"}
              </span>
            </span>
          </>
        )}
      </div>
    </div>
  )
}

const scrollTrackToSlide = (
  container: HTMLElement | null,
  slide: HTMLElement | null
) => {
  if (!container || !slide) return
  const left =
    slide.getBoundingClientRect().left -
    container.getBoundingClientRect().left +
    container.scrollLeft
  container.scrollTo({ left, behavior: "auto" })
}

const usePageTrack = (pageCount: number) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const slideRefs = useRef<(HTMLElement | null)[]>([])
  const [activePage, setActivePage] = useState(0)

  useEffect(() => {
    slideRefs.current = slideRefs.current.slice(0, pageCount)
  }, [pageCount])

  const goToPage = useCallback(
    (index: number) => {
      const safe = Math.min(Math.max(0, index), Math.max(0, pageCount - 1))
      scrollTrackToSlide(containerRef.current, slideRefs.current[safe] ?? null)
      setActivePage(safe)
    },
    [pageCount]
  )

  useEffect(() => {
    if (activePage <= pageCount - 1) return
    const safe = Math.max(0, pageCount - 1)
    const frame = requestAnimationFrame(() => goToPage(safe))
    return () => cancelAnimationFrame(frame)
  }, [activePage, goToPage, pageCount])

  useEffect(() => {
    const container = containerRef.current
    if (!container || pageCount <= 1) return

    const ratios = new Map<Element, number>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          ratios.set(entry.target, entry.intersectionRatio)
        }
        let bestIndex = 0
        let bestRatio = -1
        for (let index = 0; index < pageCount; index += 1) {
          const slide = slideRefs.current[index]
          if (!slide) continue
          const ratio = ratios.get(slide) ?? 0
          if (ratio > bestRatio) {
            bestRatio = ratio
            bestIndex = index
          }
        }
        setActivePage((current) =>
          current === bestIndex ? current : bestIndex
        )
      },
      { root: container, threshold: [0.5, 0.75, 1] }
    )

    const frame = requestAnimationFrame(() => {
      slideRefs.current.forEach((slide) => {
        if (slide) observer.observe(slide)
      })
    })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [pageCount])

  const setSlideRef = useCallback(
    (index: number) => (element: HTMLElement | null) => {
      slideRefs.current[index] = element
    },
    []
  )

  return {
    containerRef,
    setSlideRef,
    activePage: Math.min(activePage, Math.max(0, pageCount - 1)),
    goToPage,
  }
}

const useUnattendedDockPage = ({
  data,
  rowsPerPage,
  enabled,
  dwellMs,
  startDelayMs,
}: {
  data: readonly CycleHireDock[]
  rowsPerPage: number
  enabled: boolean
  dwellMs?: number
  startDelayMs?: number
}) => {
  const [heldData, setHeldData] = useState(data)
  const heldPages = useMemo(
    () => buildCycleHireDisplayPages(heldData, rowsPerPage),
    [heldData, rowsPerPage]
  )
  const pageIds = useMemo(
    () => heldPages.map(cycleHireDisplayPageId),
    [heldPages]
  )
  const sequence = useUnattendedSequence({
    itemIds: pageIds,
    dwellMs,
    startDelayMs,
    enabled: enabled && heldPages.length > 1,
  })
  const previousIndex = useRef(sequence.index)
  const previousRowsPerPage = useRef(rowsPerPage)
  const wasEnabled = useRef(enabled)
  const liveIdKey = data.map((dock) => dock.id).join("\0")
  const heldIdKey = heldData.map((dock) => dock.id).join("\0")

  useEffect(() => {
    const enabledNow = enabled && !wasEnabled.current
    const tileCountChanged = previousRowsPerPage.current !== rowsPerPage
    const boundaryChanged = previousIndex.current !== sequence.index
    const singlePageChanged = heldPages.length <= 1 && liveIdKey !== heldIdKey

    if (
      enabled &&
      (enabledNow || tileCountChanged || boundaryChanged || singlePageChanged)
    ) {
      setHeldData(data)
    }
    previousIndex.current = sequence.index
    previousRowsPerPage.current = rowsPerPage
    wasEnabled.current = enabled
  }, [
    data,
    enabled,
    heldIdKey,
    heldPages.length,
    liveIdKey,
    sequence.index,
    rowsPerPage,
  ])

  const safeIndex = Math.min(sequence.index, heldPages.length - 1)
  const heldPage = heldPages[safeIndex] ?? []
  return {
    page: refreshCycleHireDisplayPage(heldPage, data),
    pageCount: heldPages.length,
    activePage: safeIndex,
    handleFocus: sequence.handleFocus,
    handleBlur: sequence.handleBlur,
  }
}

export type CycleHireDocksDisplayProps = {
  /** Normalised bike points. Omit when rendered under `CycleHireDocks`. */
  data?: readonly CycleHireDock[]
  /** Total 48px tiles for multiple docks. A single dock always uses one tile. */
  tiles?: number
  singleDockVariant?: "roundel" | "stacked"
  behaviour?: DisplayBehaviour
  dwellMs?: number
  startDelayMs?: number
  idleReturnMs?: number
  showBroken?: boolean
  error?: string | null
  /**
   * E-bike numbers and range per dock id. Omit to show counts only.
   */
  eBikes?: CycleHireDockEBikeMap
  /**
   * Digits of each bike number shown in the dock row. "auto" shows the full
   * number with a muted prefix when it fits, otherwise the shortest
   * unambiguous suffix. 1 to 5 always shows the last N digits. The popover
   * always shows the full number. Default "auto".
   */
  eBikeNumberDigits?: EBikeNumberDigits
  /**
   * Classes for the muted leading digits of a full bike number, in the dock
   * row and the popover. Merged over "text-muted-foreground".
   */
  eBikePrefixClassName?: string
  className?: string
}

export const CycleHireDocksDisplay = ({
  data: dataProp,
  tiles: tilesProp,
  singleDockVariant = "roundel",
  behaviour = "interactive",
  dwellMs,
  startDelayMs,
  idleReturnMs = INTERACTIVE_IDLE_RETURN_MS,
  showBroken = false,
  error,
  eBikes,
  eBikeNumberDigits = "auto",
  eBikePrefixClassName,
  className,
}: CycleHireDocksDisplayProps) => {
  const data = useCycleHireDocksData(dataProp)
  const singleDock = data.length === 1 && !error
  const tiles = singleDock ? 1 : normalizeCycleHireDisplayTiles(tilesProp)
  const bodyRows = Math.max(0, tiles - 1)
  const eBikesEnabled = eBikes !== undefined
  const { rootRef, width: containerWidth } = useContainerWidth(eBikesEnabled)
  const leftColumnWidth = leftColumnWidthFor(
    containerWidth,
    singleDock && singleDockVariant !== "stacked"
  )
  const eBikePicks = useEBikePicks(
    eBikes,
    data,
    leftColumnWidth,
    eBikeNumberDigits
  )
  const pages = useMemo(
    () => buildCycleHireDisplayPages(data, bodyRows),
    [bodyRows, data]
  )
  const { containerRef, setSlideRef, activePage, goToPage } = usePageTrack(
    pages.length
  )
  const unattended = useUnattendedDockPage({
    data,
    rowsPerPage: bodyRows,
    enabled: behaviour === "unattended" && !error,
    dwellMs,
    startDelayMs,
  })
  const idleReturn = useInteractiveIdleReturn({
    enabled: behaviour === "interactive" && pages.length > 1,
    idleMs: idleReturnMs,
    onReturnToFirst: () => goToPage(0),
  })
  const style = {
    ...BOARD_RHYTHM_VARS,
    height: `calc(var(--arrivals-row) * ${tiles})`,
  } as CSSProperties

  if (error || data.length === 0) {
    const message = error ?? "No docks to show."
    return (
      <div
        className={cn("flex w-full flex-col overflow-hidden", className)}
        style={style}
        aria-label="Cycle hire docks"
        role={error ? "alert" : undefined}
      >
        <DisplayHeader pageIndex={0} pageCount={1} interactive={false} />
        {bodyRows > 0 ? <EmptyTile message={message} /> : null}
        {Array.from({ length: Math.max(0, bodyRows - 1) }, (_, index) => (
          <EmptyTile key={index} />
        ))}
      </div>
    )
  }

  const [onlyDock] = data
  if (data.length === 1 && onlyDock) {
    const dock = onlyDock
    const stacked = singleDockVariant === "stacked"
    return (
      <div
        ref={rootRef}
        className={cn("w-full overflow-hidden", className)}
        style={style}
      >
        {stacked ? (
          <SingleDockStackedTile dock={dock} showBroken={showBroken} />
        ) : (
          <SingleDockRoundelTile
            dock={dock}
            showBroken={showBroken}
            eBikePicks={eBikePicks[dock.id]}
            eBikePrefixClassName={eBikePrefixClassName}
          />
        )}
      </div>
    )
  }

  if (behaviour === "unattended") {
    return (
      <div
        ref={rootRef}
        className={cn("flex w-full flex-col overflow-hidden", className)}
        style={style}
        aria-label="Cycle hire docks"
        onFocus={unattended.handleFocus}
        onBlur={unattended.handleBlur}
      >
        <DisplayHeader
          pageIndex={unattended.activePage}
          pageCount={unattended.pageCount}
          interactive={false}
        />
        <Page
          docks={unattended.page}
          rows={bodyRows}
          showBroken={showBroken}
          eBikePicks={eBikePicks}
          eBikePrefixClassName={eBikePrefixClassName}
        />
      </div>
    )
  }

  const pageCount = pages.length

  return (
    <div
      ref={rootRef}
      className={cn("flex w-full flex-col overflow-hidden", className)}
      style={style}
      aria-label="Cycle hire docks"
      onPointerEnter={idleReturn.handlePointerEnter}
      onPointerLeave={idleReturn.handlePointerLeave}
      onPointerDown={idleReturn.handlePointerDown}
      onFocus={idleReturn.handleFocus}
      onBlur={idleReturn.handleBlur}
      onKeyDown={idleReturn.handleKeyDown}
    >
      <DisplayHeader
        pageIndex={activePage}
        pageCount={pageCount}
        interactive
        onPrevious={() => goToPage(activePage - 1)}
        onNext={() => goToPage(activePage + 1)}
      />
      <div
        ref={containerRef}
        className="flex min-w-0 snap-x snap-mandatory scrollbar-none gap-x-6 overflow-x-auto overflow-y-clip overscroll-x-contain"
        style={{ height: `calc(var(--arrivals-row) * ${bodyRows})` }}
        onScroll={idleReturn.handleScroll}
      >
        {pages.map((page, index) => (
          <section
            key={cycleHireDisplayPageId(page)}
            ref={setSlideRef(index)}
            className="h-full w-full min-w-full shrink-0 snap-start snap-always"
            aria-label={`Dock page ${index + 1} of ${pageCount}`}
          >
            <Page
              docks={page}
              rows={bodyRows}
              showBroken={showBroken}
              eBikePicks={eBikePicks}
              eBikePrefixClassName={eBikePrefixClassName}
            />
          </section>
        ))}
      </div>
    </div>
  )
}

export const CycleHireDocksDisplaySkeleton = ({
  tiles: tilesProp,
  singleDockVariant = "roundel",
  className,
}: Pick<
  CycleHireDocksDisplayProps,
  "tiles" | "singleDockVariant" | "className"
>) => {
  const tiles = normalizeCycleHireDisplayTiles(tilesProp)
  if (tiles === 1) {
    return (
      <div
        className={cn("w-full overflow-hidden", className)}
        style={{
          ...BOARD_RHYTHM_VARS,
          height: "var(--arrivals-row)",
        }}
        aria-busy="true"
        aria-label="Loading cycle hire dock"
      >
        {singleDockVariant === "stacked" ? (
          <div className={cn(TILE_CLASS, "grid grid-rows-3")} aria-hidden>
            <div className="flex items-center">
              <span className="h-2.5 w-2/5 rounded-sm bg-muted" />
            </div>
            <div className="flex gap-0.5">
              {Array.from({ length: 12 }, (_, index) => (
                <span key={index} className="min-w-0 flex-1 bg-muted" />
              ))}
            </div>
            <div className="flex items-center justify-between">
              <span className="h-2 w-1/3 rounded-sm bg-muted" />
              <span className="h-2 w-1/5 rounded-sm bg-muted" />
            </div>
          </div>
        ) : (
          <div
            className={cn(
              TILE_CLASS,
              "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 pb-1"
            )}
            aria-hidden
          >
            <TfLRoundel variant="cycles" className={ROUNDEL_CLASS} />
            <span className="h-3 w-2/5 rounded-sm bg-muted" />
            <span className="h-3 w-40 max-w-full rounded-sm bg-muted" />
            <span className="absolute inset-x-0 bottom-0 h-1 bg-muted" />
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      className={cn("w-full overflow-hidden", className)}
      style={{
        ...BOARD_RHYTHM_VARS,
        height: `calc(var(--arrivals-row) * ${tiles})`,
      }}
      aria-busy="true"
      aria-label="Loading cycle hire docks"
    >
      <DisplayHeader pageIndex={0} pageCount={1} interactive={false} />
      {Array.from({ length: Math.max(0, tiles - 1) }, (_, index) => (
        <div
          key={index}
          className={cn(TILE_CLASS, "flex items-center gap-x-3 pb-1")}
          aria-hidden="true"
        >
          <span className="h-3 w-2/5 rounded-sm bg-muted" />
          <span className="ml-auto h-3 w-1/3 rounded-sm bg-muted" />
          <span className="absolute inset-x-0 bottom-0 h-1 bg-muted" />
        </div>
      ))}
    </div>
  )
}
