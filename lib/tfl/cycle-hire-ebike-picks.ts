/**
 * Which e-bikes a cycle dock card shows, and how. Pure, so the Board and any
 * other consumer agree on the same picks.
 *
 * - Picks: best range first; a bike under the low threshold never ranks above
 *   a usable one. Fill the available row width before truncating to +N more or
 *   +N low.
 * - Bike numbers show their shortest unambiguous suffix: 3 digits, or 4 for
 *   the whole dock when any of its bikes shares its last 3 digits with another
 *   bike in the card (checked before picking), or the full number when 4
 *   digits still clash or a number is not 5 digits.
 * - Refresh stability: bikes already shown win small range jitter, and a dock
 *   keeps its longer suffix while any bike it showed is still there.
 */

/** Under this range a bike is low (amber). Matches LOW_RANGE_MILES on the server. */
export const EBIKE_LOW_RANGE_MILES = 5
/** At or above this range the battery reads high (green). Fleet median is about 27 mi. */
export const EBIKE_HIGH_RANGE_MILES = 20
/** Range changes up to this size never swap a bike already shown. */
export const EBIKE_RANGE_JITTER_MILES = 2
/** Default pick count before the row width is known. */
export const EBIKE_PICK_COUNT = 2
/** Maximum slots on one e-bike line: up to 4 bikes, or up to 3 bikes + "+N". */
export const EBIKE_MAX_SLOTS = 4
/** Width deadband (CSS px) before switching between full numbers and suffix-only. */
export const EBIKE_FORMAT_HYSTERESIS_PX = 20

/** Conservative pixel metrics for text-sm tabular-nums picks + 16px battery icon. */
const CHAR_WIDTH_PX = 8.5
const ICON_AND_GAP_PX = 21
const ITEM_GAP_PX = 12
const TRAILING_GAP_PX = 12
const HIDDEN_LABEL_BASE_PX = 40

export type CycleHireEBike = {
  /** Number printed on the bike; null when only battery data is known. */
  id: string | null
  rangeMiles: number | null
}

export type CycleHireDockEBikes = {
  /** lyft: numbers and range. website: range only. counts: nothing beyond the dock's counts. */
  source: "lyft" | "website" | "counts"
  eBikes: readonly CycleHireEBike[]
}

/** E-bike data per dock id (BikePoints_N). */
export type CycleHireDockEBikeMap = Readonly<
  Record<string, CycleHireDockEBikes>
>

export type EBikeBatteryLevel = "low" | "mid" | "high" | "unknown"

export type EBikeSuffixLength = 3 | 4 | "full"

export type EBikeDisplayFormat = "full" | "suffix"

/**
 * How many digits of each bike number the dock row shows.
 * - "auto": the full number with a muted prefix when it fits, otherwise the
 *   shortest unambiguous suffix (3 digits, 4 on a clash in the shown docks).
 * - 1 to 5: always the last N digits, in one colour, never switching to full.
 */
export type EBikeNumberDigits = "auto" | 1 | 2 | 3 | 4 | 5

export type EBikePick = {
  id: string | null
  /** What the card shows: the bike number suffix, or the range when there is no number. */
  label: string
  rangeMiles: number | null
  level: EBikeBatteryLevel
}

export type DockEBikePicks = {
  source: "lyft" | "website"
  digits: EBikeSuffixLength
  /** Full 5-digit number (muted prefix + bold suffix) when it costs no bikes; otherwise suffix-only. */
  format: EBikeDisplayFormat
  picks: EBikePick[]
  /** Bikes at the dock beyond the picks. */
  hidden: number
  /** True when every hidden bike is under the low threshold. */
  hiddenAllLow: boolean
  /** Every bike at the dock, picks first, for the detail view. */
  all: EBikePick[]
}

export type EBikePickMemory = Readonly<
  Record<
    string,
    {
      digits: EBikeSuffixLength
      shown: readonly string[]
      format?: EBikeDisplayFormat
    }
  >
>

export type PickCycleHireEBikesOptions = {
  /** Explicit cap on shown bikes per dock. Overrides rowWidthPx when set. */
  maxVisible?: number
  /** Available row width in CSS pixels; shows as many bikes as fit cleanly. */
  rowWidthPx?: number
  /** Digits of each bike number to show. Default "auto". */
  numberDigits?: EBikeNumberDigits
}

export type CycleHireEBikePicks = {
  docks: Readonly<Record<string, DockEBikePicks>>
  memory: EBikePickMemory
}

const STANDARD_ID = /^[0-9]{5}$/

export const isStandardEBikeId = (id: string): boolean => STANDARD_ID.test(id)

export const eBikeBatteryLevel = (
  rangeMiles: number | null
): EBikeBatteryLevel => {
  if (rangeMiles === null || !Number.isFinite(rangeMiles)) return "unknown"
  if (rangeMiles < EBIKE_LOW_RANGE_MILES) return "low"
  if (rangeMiles >= EBIKE_HIGH_RANGE_MILES) return "high"
  return "mid"
}

export const isLowRange = (rangeMiles: number | null): boolean =>
  eBikeBatteryLevel(rangeMiles) === "low"

const usable = (rangeMiles: number | null) =>
  rangeMiles !== null && rangeMiles >= EBIKE_LOW_RANGE_MILES

export const formatEBikeRange = (rangeMiles: number | null): string =>
  rangeMiles === null ? "Range unknown" : String(Math.round(rangeMiles)) + " mi"

export const eBikeSuffix = (id: string, digits: EBikeSuffixLength): string =>
  digits === "full" || !isStandardEBikeId(id) ? id : id.slice(-digits)

/** Split a bike number into its leading muted prefix and bold unambiguous suffix. */
export const splitEBikeNumber = (
  pick: Pick<EBikePick, "id" | "label">
): { prefix: string; suffix: string } => {
  if (
    pick.id === null ||
    pick.id.length <= pick.label.length ||
    !pick.id.endsWith(pick.label)
  ) {
    return { prefix: "", suffix: pick.label }
  }
  return {
    prefix: pick.id.slice(0, pick.id.length - pick.label.length),
    suffix: pick.label,
  }
}

const SUFFIX_ORDER: Record<EBikeSuffixLength, number> = { 3: 0, 4: 1, full: 2 }

const longer = (a: EBikeSuffixLength, b: EBikeSuffixLength) =>
  SUFFIX_ORDER[a] >= SUFFIX_ORDER[b] ? a : b

const numberedIds = (dock: CycleHireDockEBikes): string[] =>
  dock.source === "lyft"
    ? [
        ...new Set(
          dock.eBikes.flatMap((bike) => (bike.id === null ? [] : [bike.id]))
        ),
      ]
    : []

const pickText = (pick: EBikePick, format: EBikeDisplayFormat): string =>
  format === "full" && pick.id !== null ? pick.id : pick.label

const estimatePickWidth = (
  pick: EBikePick,
  format: EBikeDisplayFormat
): number =>
  Math.ceil(pickText(pick, format).length * CHAR_WIDTH_PX) + ICON_AND_GAP_PX

const estimateHiddenLabelWidth = (hiddenCount: number): number =>
  HIDDEN_LABEL_BASE_PX + Math.ceil(String(hiddenCount).length * CHAR_WIDTH_PX)

/**
 * How many bikes fit cleanly in a single row of width rowWidthPx without
 * wrapping or crowding the right-aligned +N label. Falls back to
 * EBIKE_PICK_COUNT before the width is measured.
 */
export const fitEBikeCount = (
  all: readonly EBikePick[],
  rowWidthPx?: number,
  format: EBikeDisplayFormat = "suffix"
): number => {
  if (all.length === 0) return 0
  const maxBikes =
    all.length <= EBIKE_MAX_SLOTS ? all.length : EBIKE_MAX_SLOTS - 1
  if (
    rowWidthPx === undefined ||
    !Number.isFinite(rowWidthPx) ||
    rowWidthPx <= 0
  ) {
    return Math.min(EBIKE_PICK_COUNT, maxBikes)
  }

  if (all.length <= EBIKE_MAX_SLOTS) {
    let total = 0
    for (let i = 0; i < all.length; i += 1) {
      total += (i > 0 ? ITEM_GAP_PX : 0) + estimatePickWidth(all[i]!, format)
    }
    if (total <= rowWidthPx) return all.length
  }

  let used = 0
  let count = 0
  for (let i = 0; i < maxBikes; i += 1) {
    const nextWidth =
      used + (i > 0 ? ITEM_GAP_PX : 0) + estimatePickWidth(all[i]!, format)
    const remaining = all.length - (i + 1)
    const reserved =
      remaining > 0 ? TRAILING_GAP_PX + estimateHiddenLabelWidth(remaining) : 0
    if (nextWidth + reserved <= rowWidthPx) {
      used = nextWidth
      count = i + 1
    } else {
      break
    }
  }
  return Math.max(1, count)
}

/**
 * Choose full numbers vs suffix-only for a dock. Uses full numbers whenever
 * they show at least as many bikes as suffix-only in rowWidthPx; switches to
 * suffix-only when full numbers would cost bikes. A deadband of
 * EBIKE_FORMAT_HYSTERESIS_PX prevents flicker on small width changes or
 * refreshes near the boundary.
 */
export const fitEBikeLayout = (
  all: readonly EBikePick[],
  rowWidthPx?: number,
  prevFormat?: EBikeDisplayFormat
): { format: EBikeDisplayFormat; count: number } => {
  if (all.length === 0) return { format: "suffix", count: 0 }
  const hasNumbers = all.some((pick) => pick.id !== null)
  if (
    !hasNumbers ||
    rowWidthPx === undefined ||
    !Number.isFinite(rowWidthPx) ||
    rowWidthPx <= 0
  ) {
    return { format: "suffix", count: fitEBikeCount(all, rowWidthPx, "suffix") }
  }

  const fullCount = fitEBikeCount(all, rowWidthPx, "full")
  const suffixCount = fitEBikeCount(all, rowWidthPx, "suffix")

  if (prevFormat === "full") {
    if (fullCount >= suffixCount) return { format: "full", count: fullCount }
    const bufferedFull = fitEBikeCount(
      all,
      rowWidthPx + EBIKE_FORMAT_HYSTERESIS_PX,
      "full"
    )
    if (bufferedFull >= suffixCount) return { format: "full", count: fullCount }
    return { format: "suffix", count: suffixCount }
  }

  if (prevFormat === "suffix") {
    if (fullCount < suffixCount) return { format: "suffix", count: suffixCount }
    const bufferedFull = fitEBikeCount(
      all,
      Math.max(1, rowWidthPx - EBIKE_FORMAT_HYSTERESIS_PX),
      "full"
    )
    if (bufferedFull >= suffixCount) return { format: "full", count: fullCount }
    return { format: "suffix", count: suffixCount }
  }

  return fullCount < suffixCount
    ? { format: "suffix", count: suffixCount }
    : { format: "full", count: fullCount }
}

/**
 * Suffix length per dock, from every numbered bike in the card. A dock goes
 * to 4 digits when any of its bikes shares its last 3 with another bike in
 * any dock, and to the full number when 4 digits still clash. A dock keeps a
 * longer length from memory while any bike it showed is still there.
 */
export const dockSuffixLengths = (
  data: CycleHireDockEBikeMap,
  memory: EBikePickMemory = {}
): Record<string, EBikeSuffixLength> => {
  const idsByDock = Object.entries(data).map(
    ([dockId, dock]) => [dockId, numberedIds(dock)] as const
  )
  const owners = (digits: 3 | 4) => {
    const map = new Map<string, Set<string>>()
    for (const [, ids] of idsByDock) {
      for (const id of ids) {
        if (!isStandardEBikeId(id)) continue
        const key = id.slice(-digits)
        const set = map.get(key) ?? new Set<string>()
        set.add(id)
        map.set(key, set)
      }
    }
    return map
  }
  const by3 = owners(3)
  const by4 = owners(4)
  const clashes = (
    ids: readonly string[],
    map: Map<string, Set<string>>,
    digits: 3 | 4
  ) =>
    ids.some(
      (id) =>
        isStandardEBikeId(id) && (map.get(id.slice(-digits))?.size ?? 0) > 1
    )

  const lengths: Record<string, EBikeSuffixLength> = {}
  for (const [dockId, ids] of idsByDock) {
    let digits: EBikeSuffixLength = clashes(ids, by3, 3) ? 4 : 3
    const remembered = memory[dockId]
    if (remembered && remembered.shown.some((id) => ids.includes(id))) {
      digits = longer(digits, remembered.digits)
    }
    if (digits === 4 && clashes(ids, by4, 4)) digits = "full"
    lengths[dockId] = digits
  }
  return lengths
}

/**
 * Order bikes for display. Usable bikes first, then range, with bikes shown
 * last time given EBIKE_RANGE_JITTER_MILES of credit so jitter never swaps
 * them out. Previously shown bikes keep their old relative order within the
 * same credit.
 */
export const rankDockEBikes = (
  bikes: readonly CycleHireEBike[],
  shown: readonly string[] = []
): CycleHireEBike[] => {
  const shownIndex = new Map(shown.map((id, index) => [id, index]))
  const wasShown = (bike: CycleHireEBike) =>
    bike.id !== null && shownIndex.has(bike.id)
  const score = (bike: CycleHireEBike) =>
    (bike.rangeMiles ?? -1) + (wasShown(bike) ? EBIKE_RANGE_JITTER_MILES : 0)
  const ranked = [...bikes].sort(
    (a, b) =>
      Number(usable(b.rangeMiles)) - Number(usable(a.rangeMiles)) ||
      score(b) - score(a) ||
      Number(wasShown(b)) - Number(wasShown(a)) ||
      (a.id ?? "").localeCompare(b.id ?? "")
  )
  for (let pass = 0; pass < ranked.length; pass += 1) {
    let swapped = false
    for (let i = 0; i < ranked.length - 1; i += 1) {
      const a = ranked[i]!
      const b = ranked[i + 1]!
      if (
        wasShown(a) &&
        wasShown(b) &&
        usable(a.rangeMiles) === usable(b.rangeMiles) &&
        Math.abs((a.rangeMiles ?? -1) - (b.rangeMiles ?? -1)) <=
          EBIKE_RANGE_JITTER_MILES &&
        (shownIndex.get(b.id!) ?? 0) < (shownIndex.get(a.id!) ?? 0)
      ) {
        ranked[i] = b
        ranked[i + 1] = a
        swapped = true
      }
    }
    if (!swapped) break
  }
  return ranked
}

const toPick = (
  bike: CycleHireEBike,
  digits: EBikeSuffixLength,
  fixedDigits?: 1 | 2 | 3 | 4 | 5
): EBikePick => ({
  id: bike.id,
  label:
    bike.id === null
      ? formatEBikeRange(bike.rangeMiles)
      : fixedDigits !== undefined
        ? bike.id.slice(-fixedDigits)
        : eBikeSuffix(bike.id, digits),
  rangeMiles: bike.rangeMiles,
  level: eBikeBatteryLevel(bike.rangeMiles),
})

/**
 * Picks for every dock in the card. Docks with no bikes, counts-only data,
 * or range-only data with no ranges are left out, so the card shows no
 * e-bike detail for them. Pass the returned memory back on the next refresh.
 */
export const pickCycleHireEBikes = (
  data: CycleHireDockEBikeMap,
  memory: EBikePickMemory = {},
  options: PickCycleHireEBikesOptions = {}
): CycleHireEBikePicks => {
  const lengths = dockSuffixLengths(data, memory)
  const docks: Record<string, DockEBikePicks> = {}
  // A dock missing from this refresh keeps what it showed, for when it returns.
  const nextMemory: Record<
    string,
    {
      digits: EBikeSuffixLength
      shown: readonly string[]
      format?: EBikeDisplayFormat
    }
  > = Object.fromEntries(
    Object.entries(memory).filter(([dockId]) => !(dockId in data))
  )

  for (const [dockId, dock] of Object.entries(data)) {
    if (dock.source === "counts") continue
    const bikes =
      dock.source === "lyft"
        ? dock.eBikes.filter((bike) => bike.id !== null)
        : dock.eBikes.filter((bike) => bike.rangeMiles !== null)
    if (bikes.length === 0) continue

    const fixedDigits =
      options.numberDigits !== undefined && options.numberDigits !== "auto"
        ? options.numberDigits
        : undefined
    const digits = lengths[dockId] ?? 3
    const ranked = rankDockEBikes(bikes, memory[dockId]?.shown)
    const all = ranked.map((bike) => toPick(bike, digits, fixedDigits))
    const layout =
      options.maxVisible !== undefined
        ? {
            format: "suffix" as EBikeDisplayFormat,
            count: Math.max(
              1,
              Math.min(all.length, Math.floor(options.maxVisible))
            ),
          }
        : fixedDigits !== undefined
          ? {
              format: "suffix" as EBikeDisplayFormat,
              count: fitEBikeCount(all, options.rowWidthPx, "suffix"),
            }
          : fitEBikeLayout(all, options.rowWidthPx, memory[dockId]?.format)
    const picks = all.slice(0, layout.count)
    const rest = all.slice(layout.count)
    docks[dockId] = {
      source: dock.source,
      digits,
      format: layout.format,
      picks,
      hidden: rest.length,
      hiddenAllLow:
        rest.length > 0 && rest.every((bike) => bike.level === "low"),
      all,
    }
    if (dock.source === "lyft") {
      nextMemory[dockId] = {
        digits,
        format: layout.format,
        shown: picks.flatMap((pick) => (pick.id === null ? [] : [pick.id])),
      }
    }
  }
  return { docks, memory: nextMemory }
}

/** "+3 more", or "+2 low" when every hidden bike is low. Null when nothing is hidden. */
export const hiddenEBikesLabel = (picks: DockEBikePicks): string | null =>
  picks.hidden === 0
    ? null
    : "+" + String(picks.hidden) + " " + (picks.hiddenAllLow ? "low" : "more")

/** Spoken summary for the dock's e-bike line. */
export const eBikeLineLabel = (
  dockName: string,
  picks: DockEBikePicks
): string => {
  const parts = picks.picks.map((pick) =>
    pick.id === null
      ? "e-bike, " + formatEBikeRange(pick.rangeMiles)
      : "bike " +
        (picks.format === "full" ? pick.id : pick.label) +
        ", " +
        formatEBikeRange(pick.rangeMiles)
  )
  const hidden = hiddenEBikesLabel(picks)
  return (
    "E-bikes at " +
    dockName +
    ": " +
    [...parts, hidden].filter(Boolean).join("; ") +
    ". Show all"
  )
}
