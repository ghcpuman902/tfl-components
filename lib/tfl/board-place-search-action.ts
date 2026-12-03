"use server"

import { searchBusStops } from "@/lib/tfl/actions"
import { filterNamedPlaces } from "@/lib/tfl/board-nearby"
import { formatBikePointId, normalizeBusRouteIds } from "@/lib/tfl/board-panels"
import {
  findStopPointNode,
  isBoardableBusStopId,
  mapStopPoint,
} from "@/lib/tfl/bus-stop-shape"
import { getTflClient } from "@/lib/tfl/client"
import { getExplorerRiverPiers } from "@/lib/tfl/explorer/points-river"
import {
  normaliseBikePoint,
  type ExplorerPoint,
} from "@/lib/tfl/explorer-point-normalise"
import {
  busStopToExplorerPoint,
  riverPierToExplorerPoint,
} from "@/lib/tfl/customise-editor-map"
import { distanceMeters } from "@/lib/tfl/geo"

export type BoardPlaceKind = "bus" | "river" | "cycle"

export type BoardPlaceHit = {
  id: string
  name: string
  context?: string
  stopLetter?: string
}

export type SearchBoardPlacesResult =
  { ok: true; places: BoardPlaceHit[] } | { ok: false; error: string }

export type BoardBusStopRoutesResult =
  { ok: true; routes: readonly string[] } | { ok: false; error: string }

export type BoardCycleDockLabelsResult =
  { ok: true; labels: Record<string, string> } | { ok: false; error: string }

export type BoardPlaceLabelResult =
  | { ok: true; place: BoardPlaceHit }
  /** `unknown`: TfL has no such stop or pier (not a failed read), so callers may drop the id. */
  | { ok: false; error: string; unknown?: true }

const MAX_CYCLE_DOCK_LABELS = 16

/**
 * Routes that serve a boarding-point bus stop. Used to prefill `b.sr`.
 */
export async function getBoardBusStopRoutes(
  stopId: string
): Promise<BoardBusStopRoutesResult> {
  const trimmed = stopId.trim()
  if (!trimmed || !isBoardableBusStopId(trimmed)) {
    return { ok: false, error: "No bus stop selected." }
  }

  try {
    const client = getTflClient()
    const details = await client.stopPoint.get([trimmed])
    const detail = Array.isArray(details) ? details[0] : details
    const stop = detail
      ? mapStopPoint(findStopPointNode(detail, trimmed))
      : null
    return { ok: true, routes: normalizeBusRouteIds(stop?.lines ?? []) }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not load routes."
    return { ok: false, error: message }
  }
}

/**
 * Where each route at a stop is heading, from TfL's timetable (not live
 * arrivals), so a route with no bus due (a night route by day) still names
 * its destination. Keyed by stop, then by lower-case route id.
 */
export async function getBoardBusStopDestinations(
  stopIds: readonly string[]
): Promise<Record<string, Record<string, string>>> {
  const ids = [
    ...new Set(stopIds.map((id) => id.trim()).filter(isBoardableBusStopId)),
  ].slice(0, MAX_CYCLE_DOCK_LABELS)
  const client = getTflClient()
  const entries = await Promise.all(
    ids.map(async (id) => {
      const byRoute: Record<string, string> = {}
      try {
        for (const section of await client.stopPoint.getRoute(id)) {
          const route = (section.lineId ?? "").toLowerCase()
          const text = (
            section.vehicleDestinationText ||
            section.destinationName ||
            ""
          ).trim()
          if (route && text && !byRoute[route]) byRoute[route] = text
        }
      } catch {
        // No timetable for this stop: its rows fall back to live arrivals only.
      }
      return [id, byRoute] as const
    })
  )
  return Object.fromEntries(entries)
}

export async function getBoardRiverPiers(): Promise<SearchBoardPlacesResult> {
  try {
    const piers = await getExplorerRiverPiers()
    return {
      ok: true,
      places: piers.map((pier) => ({
        id: pier.id,
        name: pier.name,
        context: pier.lines.join(", "),
      })),
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not load piers."
    return { ok: false, error: message }
  }
}

export type BoardRiverPiersMapResult =
  { ok: true; piers: ExplorerPoint[] } | { ok: false; error: string }

/** Every river pier with coordinates, for the Customise River boats map. */
export async function getBoardRiverPiersWithCoords(): Promise<BoardRiverPiersMapResult> {
  try {
    const piers = await getExplorerRiverPiers()
    return {
      ok: true,
      piers: piers
        .map(riverPierToExplorerPoint)
        .filter(
          (pier) => typeof pier.lat === "number" && typeof pier.lon === "number"
        ),
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not load piers."
    return { ok: false, error: message }
  }
}

export type BoardBusStopsMapResult =
  { ok: true; stops: ExplorerPoint[] } | { ok: false; error: string }

/** Bus stops already on the board, with coordinates, for the Customise map. */
export async function getBoardBusStopsWithCoords(
  ids: readonly string[]
): Promise<BoardBusStopsMapResult> {
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))]
  if (unique.length === 0) return { ok: true, stops: [] }
  try {
    const client = getTflClient()
    const details = await Promise.all(
      unique.map((id) => client.stopPoint.get([id]).catch(() => null))
    )
    const stops: ExplorerPoint[] = []
    for (const [index, raw] of details.entries()) {
      const id = unique[index]
      if (!id || !isBoardableBusStopId(id) || !raw) continue
      const detail = Array.isArray(raw) ? raw[0] : raw
      const stop = detail ? mapStopPoint(findStopPointNode(detail, id)) : null
      if (!stop || typeof stop.lat !== "number" || typeof stop.lon !== "number")
        continue
      stops.push(busStopToExplorerPoint(stop))
    }
    return { ok: true, stops }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not load these stops."
    return { ok: false, error: message }
  }
}

export async function getBoardPlaceLabel(
  kind: "bus" | "river",
  id: string
): Promise<BoardPlaceLabelResult> {
  const trimmed = id.trim()
  if (!trimmed) return { ok: false, error: "No stop selected." }

  try {
    if (kind === "river") {
      const piers = await getExplorerRiverPiers()
      const pier = piers.find((item) => item.id === trimmed)
      if (!pier) return { ok: false, error: "Unknown pier.", unknown: true }
      return {
        ok: true,
        place: {
          id: pier.id,
          name: pier.name,
          context: pier.lines.join(", "),
        },
      }
    }

    if (!isBoardableBusStopId(trimmed)) {
      return { ok: false, error: "Unknown bus stop.", unknown: true }
    }
    const client = getTflClient()
    const details = await client.stopPoint.get([trimmed])
    const detail = Array.isArray(details) ? details[0] : details
    const stop = detail
      ? mapStopPoint(findStopPointNode(detail, trimmed))
      : null
    if (!stop) return { ok: false, error: "Unknown bus stop.", unknown: true }
    return {
      ok: true,
      place: {
        id: stop.id,
        name: stop.name,
        stopLetter: stop.stopLetter,
        context: stop.towards ? `towards ${stop.towards}` : undefined,
      },
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not load stop name."
    // TfL answers an id it has no record of with a 404: that is "unknown", not a failed read.
    return /\b404\b|not found/i.test(message)
      ? { ok: false, error: "Unknown bus stop.", unknown: true }
      : { ok: false, error: message }
  }
}

/**
 * Names for docks already on the board. Caps the list so this is not an
 * open BikePoint proxy.
 */
export async function getBoardCycleDockLabels(
  ids: readonly string[]
): Promise<BoardCycleDockLabelsResult> {
  const unique = [
    ...new Set(ids.map((id) => formatBikePointId(id)).filter(Boolean)),
  ].slice(0, MAX_CYCLE_DOCK_LABELS)
  if (unique.length === 0) return { ok: true, labels: {} }

  try {
    const client = getTflClient()
    const labels: Record<string, string> = {}
    await Promise.all(
      unique.map(async (id) => {
        try {
          const dock = await client.bikePoint.getById(id)
          const point = normaliseBikePoint(dock)
          if (!point) return
          labels[formatBikePointId(point.id)] = point.name
        } catch {
          // Skip unknown or failed ids; chips fall back to a short id.
        }
      })
    )
    return { ok: true, labels }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not load dock names."
    return { ok: false, error: message }
  }
}

export type BoardCycleDocksResult =
  { ok: true; docks: ExplorerPoint[] } | { ok: false; error: string }

const DOCK_NEAR_RADIUS_METERS = 500
const DOCK_RESULT_LIMIT = 12

const dockPoints = (
  docks: readonly Parameters<typeof normaliseBikePoint>[0][]
) => {
  const seen = new Set<string>()
  return docks.flatMap((dock) => {
    const point = normaliseBikePoint(dock)
    if (!point || seen.has(point.id)) return []
    seen.add(point.id)
    return [{ ...point, id: formatBikePointId(point.id) }]
  })
}

/**
 * Docks for the Cycle hire editor's search, with their counts: by name when
 * there is a query, else the docks nearest `near`. Nearest first either way.
 */
export async function searchBoardCycleDocks(
  query: string,
  near?: { lat: number; lon: number }
): Promise<BoardCycleDocksResult> {
  const trimmed = query.trim()
  try {
    const client = getTflClient()
    const points =
      trimmed.length >= 2
        ? dockPoints(await client.bikePoint.search({ query: trimmed }))
        : near
          ? dockPoints(
              (
                await client.bikePoint.getByRadius({
                  lat: near.lat,
                  lon: near.lon,
                  radius: DOCK_NEAR_RADIUS_METERS,
                })
              ).places
            )
          : []
    const distance = (point: ExplorerPoint) =>
      near && point.lat != null && point.lon != null
        ? distanceMeters(near.lat, near.lon, point.lat, point.lon)
        : Infinity
    return {
      ok: true,
      docks: [...points]
        .sort((a, b) => distance(a) - distance(b))
        .slice(0, DOCK_RESULT_LIMIT),
    }
  } catch {
    return { ok: false, error: "Dock search is unavailable right now." }
  }
}

/**
 * Every dock within `radius` of a point, with its counts: one map cell's
 * worth for the Cycle hire map as it is panned (lib/tfl/customise-map-viewport).
 */
export async function getCycleDocksAround(
  lat: number,
  lon: number,
  radius: number
): Promise<BoardCycleDocksResult> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { ok: false, error: "Invalid coordinates." }
  }
  try {
    const { places } = await getTflClient().bikePoint.getByRadius({
      lat,
      lon,
      radius: Math.min(Math.max(radius, 100), 1_000),
    })
    return { ok: true, docks: dockPoints(places) }
  } catch {
    return { ok: false, error: "Docks are unavailable right now." }
  }
}

/** Docks already on the board, with their counts. Capped like the labels. */
export async function getBoardCycleDocks(
  ids: readonly string[]
): Promise<BoardCycleDocksResult> {
  const unique = [
    ...new Set(ids.map((id) => formatBikePointId(id)).filter(Boolean)),
  ].slice(0, MAX_CYCLE_DOCK_LABELS)
  if (unique.length === 0) return { ok: true, docks: [] }
  try {
    const client = getTflClient()
    const docks = await Promise.all(
      unique.map((id) => client.bikePoint.getById(id).catch(() => null))
    )
    return {
      ok: true,
      docks: dockPoints(docks.flatMap((dock) => (dock ? [dock] : []))),
    }
  } catch {
    return { ok: false, error: "Could not load these docks." }
  }
}

/**
 * Discover a bus stop, river pier, or cycle dock for the Board builder.
 * Pins go into the hash; `/board/view` does not search.
 */
export async function searchBoardPlaces(
  kind: BoardPlaceKind,
  query: string
): Promise<SearchBoardPlacesResult> {
  const trimmed = query.trim()
  if (trimmed.length < 2) {
    return { ok: false, error: "Enter at least 2 characters to search." }
  }

  try {
    if (kind === "bus") {
      const result = await searchBusStops(trimmed)
      if (!result.ok) return result
      return {
        ok: true,
        places: result.stops.map((stop) => ({
          id: stop.id,
          name: stop.name,
          stopLetter: stop.stopLetter,
          context: stop.towards ? `towards ${stop.towards}` : undefined,
        })),
      }
    }

    if (kind === "river") {
      const piers = await getExplorerRiverPiers()
      return {
        ok: true,
        places: filterNamedPlaces(piers, trimmed).map((pier) => ({
          id: pier.id,
          name: pier.name,
          context: pier.lines.join(", "),
        })),
      }
    }

    const client = getTflClient()
    const docks = await client.bikePoint.search({ query: trimmed })
    const places: BoardPlaceHit[] = []
    const seen = new Set<string>()
    for (const dock of docks) {
      const point = normaliseBikePoint(dock)
      if (!point) continue
      const id = formatBikePointId(point.id)
      if (!id || seen.has(id)) continue
      seen.add(id)
      places.push({ id, name: point.name })
      if (places.length >= 8) break
    }
    return { ok: true, places }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Search failed."
    return { ok: false, error: message }
  }
}
