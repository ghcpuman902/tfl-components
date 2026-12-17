import { STATION_HUBS, type RealtimePrediction } from "tfl-ts"
import type { RailArrivalsLine } from "@/lib/tfl/arrivals-prepare"
import type { BusBoardRow } from "@/lib/tfl/homepage-live/bus-stop-arrivals"
import { HOMEPAGE_LINE_IDS } from "@/lib/tfl/homepage-live/line-ids"
import { stationHubCanonical } from "@/lib/tfl/vehicle-hop-graph"
import { tidyTowards } from "@/lib/tfl/display-name"
import { formatStationName } from "@/lib/tfl/diagram-station"
import { resolveStationIdAlias } from "@/lib/tfl/station-id-aliases"

/**
 * Adapters from the homepage's shared data to the `RealtimePrediction[]` the
 * live Board's `RailArrivalsBoard` / `BusArrivalsBoard` take. The homepage
 * keeps its one network poll (and its replay frames); the Board components
 * do all the grouping, ordering and drawing.
 */

/** A row this long past its ETA is a train that has left. */
const LEFT_AFTER_S = 20

const HOMEPAGE_LINES: ReadonlySet<string> = new Set(HOMEPAGE_LINE_IDS)

/** How long a stop's last rows stand in when TfL stops sending that stop. */
const STALE_FOR_MS = 90_000

/** A prediction the Board can show, with where it came from. */
export type StationArrivalRow = RealtimePrediction & {
  /** The stop id is not in the bundled data: TfL's own name is kept. */
  unknown?: true
  /** TfL left this stop out of the latest poll: served from the last one. */
  stale?: true
}

/** Last rows per stop (hub canonical id), carried between polls by the caller. */
export type StationArrivalsCache = Map<
  string,
  { rows: readonly RealtimePrediction[]; receivedAt: number }
>

const isKnownStationId = (id: string): boolean =>
  STATION_HUBS[resolveStationIdAlias(id)] !== undefined

const nameKey = (name: string | undefined): string =>
  formatStationName(name ?? "").toLowerCase()

/**
 * The station's rows out of one network poll. `receivedAt` is the TfL read
 * and `ageSec` how long ago that was, so `timeToStation` keeps counting down
 * between polls (0 for a recorded frame). Rows that have left are dropped.
 *
 * Bundled data is a hint: a row at a stop id it does not know is kept when
 * the id is one of `stopIds` or TfL names the same station, keeps TfL's
 * name and is marked `unknown`. With a `cache`, a stop TfL leaves out of
 * this poll is served from its last rows for a short while, marked `stale`.
 */
export const stationArrivalsFromSnapshot = ({
  rows,
  stopIds,
  receivedAt,
  ageSec = 0,
  stationName,
  cache,
}: {
  rows: readonly RealtimePrediction[]
  stopIds: readonly string[]
  receivedAt: number
  ageSec?: number
  stationName?: string
  cache?: StationArrivalsCache
}): StationArrivalRow[] => {
  const here = new Set(stopIds.map(stationHubCanonical))
  const hereName = stationName ? nameKey(stationName) : ""
  const fresh = new Map<string, RealtimePrediction[]>()
  for (const row of rows) {
    if (!row.lineId || !row.naptanId) continue
    const stop = stationHubCanonical(row.naptanId)
    const named =
      hereName !== "" &&
      !isKnownStationId(row.naptanId) &&
      nameKey(row.stationName) === hereName
    if (!here.has(stop) && !named) continue
    const key = here.has(stop) ? stop : row.naptanId
    fresh.set(key, [...(fresh.get(key) ?? []), row])
  }

  const out: StationArrivalRow[] = []
  const push = (row: RealtimePrediction, stale: boolean) => {
    const eta = Date.parse(row.expectedArrival ?? "")
    if (!Number.isFinite(eta)) return
    const left = (eta - receivedAt) / 1000 - ageSec
    if (left < -LEFT_AFTER_S) return
    const unknown = !isKnownStationId(row.naptanId ?? "")
    out.push({
      ...row,
      ...(stationName && !unknown ? { stationName } : {}),
      timeToStation: Math.max(0, Math.round(left)),
      ...(unknown ? { unknown: true as const } : {}),
      ...(stale ? { stale: true as const } : {}),
    })
  }

  for (const [key, stopRows] of fresh) {
    cache?.set(key, { rows: stopRows, receivedAt })
    for (const row of stopRows) push(row, false)
  }
  if (cache) {
    for (const stop of here) {
      if (fresh.has(stop)) continue
      const last = cache.get(stop)
      if (!last || last.receivedAt >= receivedAt) continue
      if (receivedAt - last.receivedAt > STALE_FOR_MS) {
        cache.delete(stop)
        continue
      }
      for (const row of last.rows) push(row, true)
    }
  }
  return out
}

/**
 * The station's serving lines that the network poll carries. A line it does
 * not poll (National Rail, Thameslink) would otherwise sit on the Board as
 * "No arrivals right now", which would be wrong.
 */
export const homepageServingLines = (
  lines: readonly RailArrivalsLine[] | undefined
): RailArrivalsLine[] | undefined => {
  const kept = lines?.filter((line) => HOMEPAGE_LINES.has(line.lineId))
  return kept?.length ? kept : undefined
}

/**
 * The homepage bus read as Board predictions. `at` is the instant the
 * `etaSec` values count from (for `expectedArrival`).
 */
export const busArrivalsFromRows = ({
  rows,
  stopId,
  stopName,
  stopLetter,
  at,
}: {
  rows: readonly BusBoardRow[]
  stopId: string
  stopName?: string
  stopLetter?: string
  at: number
}): RealtimePrediction[] =>
  rows.map((row) => {
    const prediction: Record<string, unknown> = {
      naptanId: stopId,
      lineId: row.route.toLowerCase(),
      lineName: row.route,
      modeName: "bus",
      destinationName: row.destination,
      timeToStation: Math.max(0, Math.round(row.etaSec)),
      expectedArrival: new Date(at + row.etaSec * 1000).toISOString(),
    }
    if (stopName) prediction.stationName = stopName
    if (stopLetter) prediction.platformName = stopLetter
    if (row.towards) prediction.towards = tidyTowards(row.towards)
    if (row.vehicleId) prediction.vehicleId = row.vehicleId
    return prediction as unknown as RealtimePrediction
  })
