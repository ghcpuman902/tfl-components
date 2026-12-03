import type { RealtimePrediction } from "tfl-ts"
import { RAIL_ARRIVALS_DEFAULT_PAGE_SIZE } from "@/lib/tfl/arrivals-defaults"
import type { ArrivalsStatusSignal } from "@/lib/tfl/arrivals-empty"
import {
  ArrivalsBoardSkeleton,
  ArrivalsBoardView,
  resolveArrivalsHeading,
  type ArrivalsBoardChromeProps,
  type ArrivalsBoardClassNames,
} from "@/components/tfl/arrivals/arrivals-board-view"
import {
  prepareRailArrivals,
  type RailArrivalsBoundSortBy,
  type RailArrivalsLine,
  type RailArrivalsLineGroup,
  type RailArrivalsLineSortBy,
  type RailArrivalsSortBy,
} from "@/lib/tfl/arrivals-prepare"
import { railRoundelPreset } from "@/lib/tfl/roundel-presets"
import type { DisplayBehaviour } from "@/lib/tfl/unattended-sequence"

export { RAIL_ARRIVALS_DEFAULT_PAGE_SIZE } from "@/lib/tfl/arrivals-defaults"

export type RailArrivalsBoardProps = ArrivalsBoardChromeProps & {
  /**
   * Normalised arrivals from `tfl.stopPoint.getArrivals` (`RealtimePrediction[]`).
   * Missing/`undefined` treated as an empty list. The board sorts this itself.
   */
  data?: readonly RealtimePrediction[]
  /**
   * Optional serving lines for this stop. Lines with no predictions still
   * render an empty row in canonical `LINE_ORDER` (“No arrivals right now.”
   * or overnight ended). Order in this array is ignored unless
   * `lineSortBy="source"` — use `lineOrder` for an explicit section order.
   * While `loading` with no data, these lines hold their loaded height
   * (two bounds when `bounds` is unknown) instead of the generic skeleton.
   */
  lines?: readonly RailArrivalsLine[]
  /**
   * Merge listed line ids into one section (shared platforms). Off by default.
   * Each row keeps its originating `lineId` so mixed-line groups can show a
   * line chip. Groups with fewer than two ids are ignored.
   */
  lineGroups?: readonly RailArrivalsLineGroup[]
  /**
   * Current time (ms) — drops predictions whose `timeToLive` has already
   * expired (Weaver/Elizabeth line "self-destination" rows that keep
   * counting up after the train has effectively already arrived; see
   * `docs/arrivals-shared-platforms.md`). Pass `Date.now()` captured
   * alongside `data` at fetch time. Omit to skip this filter.
   */
  now?: number
  /**
   * When the board opened (ms). Before the first fetch, overnight, a line most
   * likely loads as "Service has ended", so it holds that shape and nothing jumps.
   */
  heldAt?: number
  /**
   * Optional current line status from the app. Classification signal; rail
   * leftover tiles and empty-row chips may show the official description when
   * that status affects this stop. Pass `stopPointId` and fetch
   * `getStatus({ detail: true })` so part closures elsewhere on the line are
   * not painted here. Omit on docs/live boards that do not already have status.
   */
  lineStatus?: readonly ArrivalsStatusSignal[]
  /**
   * Refetch after `error`. The board then keeps its line and direction tiles
   * (or, with no `lines`, the loading shell) around a short note and a Try
   * again control. Without it, an error with no `lines` is one tile.
   * When a later fetch fails, keep passing the last loaded `data` and its
   * `now`: the board holds that shape and never paints those rows.
   */
  onRetry?: () => void
  /** Arrival order within each bound. Default `timeToStation`. */
  sortBy?: RailArrivalsSortBy
  /** Line section order. Default `canonical` (`LINE_ORDER`). */
  lineSortBy?: RailArrivalsLineSortBy
  /**
   * Explicit line section order. Listed lines rank by list position; unlisted
   * lines follow, canonical among themselves. Ordering only — does not seed
   * or hide lines. When set, overrides `lineSortBy`.
   */
  lineOrder?: readonly string[]
  /** Bound order within a line. Default `compass` (West→East, North→South). */
  boundSortBy?: RailArrivalsBoundSortBy
  /**
   * Max predictions kept per compass bound after ordering. Does not drop later
   * lines. Headers and empty rows do not count. Default 16.
   */
  maxRows?: number
  /**
   * Visible arrivals per bound — also the fixed subgroup height. Short pages
   * fill with dashes and “No more arrivals”, or a rail leftover status tile
   * in that spare. Empty seeded groups do the same with “No arrivals right
   * now.” (or overnight ended). Default 3. Overridden per line by
   * `pageSizeByLine`.
   */
  pageSize?: number
  /**
   * ID-keyed rows-per-bound override. Falls back to `pageSize` (then the
   * default) for lines not listed. Each value applies to every bound on that
   * line.
   */
  pageSizeByLine?: Readonly<Record<string, number>>
  /** Interactive pager vs unattended auto-advance. Default interactive. */
  behaviour?: DisplayBehaviour
  /** Unattended: keep the first arrival visible while later slots rotate. */
  pinFirst?: boolean
  dwellMs?: number
  startDelayMs?: number
  /** Interactive: return to page 1 after this many idle milliseconds. */
  idleReturnMs?: number
  /**
   * Root classes, merged over the board container
   * (`data-slot="arrivals-board"`). Use `classNames` for board-width
   * arrangements — the root is the `arrivals` container itself.
   */
  className?: string
  /**
   * Layout-level class overrides for generated parts. `groups` arranges the
   * line sections against the board container (`/arrivals`); `subgroups`
   * arranges bounds against their own line section (`/arrivals-group`), so a
   * narrow line column keeps its bounds stacked even on a wide board.
   */
  classNames?: ArrivalsBoardClassNames
}

export const RailArrivalsBoardSkeleton = ({
  className,
  stopName,
}: {
  className?: string
  stopName?: string
} = {}) => (
  <ArrivalsBoardSkeleton
    mode="rail"
    className={className}
    stopName={stopName}
  />
)

/**
 * Rail arrivals board. Groups by line (or `lineGroups` merge), then compass
 * bound or platform. Fetching, caching, and polling stay in the app.
 *
 * Defaults: canonical `LINE_ORDER` (empty lines keep their slot), compass
 * bound order, `timeToStation` within each bound. Optional `lines[].bounds`
 * seeds empty bound groups from station metadata. Each bound occupies
 * `pageSize` arrival tiles (or `pageSizeByLine[lineId]`); hover the bound
 * group to page the rest. Uniform platforms hoist into the bound heading.
 */
export const RailArrivalsBoard = ({
  data,
  lines,
  lineGroups,
  now,
  heldAt,
  lineStatus,
  sortBy = "timeToStation",
  lineSortBy = "canonical",
  lineOrder,
  boundSortBy = "compass",
  maxRows = 16,
  pageSize = RAIL_ARRIVALS_DEFAULT_PAGE_SIZE,
  pageSizeByLine,
  behaviour,
  pinFirst,
  dwellMs,
  startDelayMs,
  idleReturnMs,
  onRetry,
  loading = false,
  error = null,
  className,
  classNames,
  ...chrome
}: RailArrivalsBoardProps) => {
  const rows = data ?? []
  const heading = resolveArrivalsHeading(chrome.stopName, rows)
  // Overground, Elizabeth line, DLR and Tram stations wear their own roundel.
  const roundel =
    chrome.roundel ??
    railRoundelPreset([
      ...(lines ?? []).map((line) => line.modeName),
      ...rows.map((row) => row.modeName),
    ])
  // Seeded lines paint their loaded footprint; without them, the shell holds.
  if (
    !lines?.length &&
    rows.length === 0 &&
    (error ? onRetry && now === undefined : loading)
  ) {
    return (
      <ArrivalsBoardSkeleton
        mode="rail"
        roundel={roundel}
        className={className}
        stopName={heading}
        error={error}
        retry={onRetry ? { onRetry, retrying: loading } : undefined}
      />
    )
  }

  const prepared = prepareRailArrivals({
    data: rows,
    lines,
    lineGroups,
    now,
    sortBy,
    lineSortBy,
    lineOrder,
    boundSortBy,
    maxRows,
  })

  return (
    <ArrivalsBoardView
      mode="rail"
      prepared={prepared}
      loading={loading}
      error={error}
      pageSize={pageSize}
      pageSizeByLine={pageSizeByLine}
      behaviour={behaviour}
      pinFirst={pinFirst}
      dwellMs={dwellMs}
      startDelayMs={startDelayMs}
      idleReturnMs={idleReturnMs}
      now={now}
      heldAt={heldAt}
      lineStatus={lineStatus}
      onRetry={onRetry}
      className={className}
      classNames={classNames}
      {...chrome}
      roundel={roundel}
      stopName={heading}
    />
  )
}

export type { ArrivalsBoardClassNames, RailArrivalsLine, RailArrivalsLineGroup }
export type {
  RailArrivalsBoundSortBy,
  RailArrivalsLineSortBy,
  RailArrivalsSortBy,
} from "@/lib/tfl/arrivals-prepare"
/**
 * Re-exported so `data` and `tfl.stopPoint.getArrivals()` can be typed from
 * this one module — no separate `tfl-ts` import to keep in sync, no cast.
 */
export type { RealtimePrediction } from "tfl-ts"
