import type {
  CycleHireDockEBikeMap,
  CycleHireDockEBikes,
  CycleHireEBike,
} from "@/lib/tfl/cycle-hire-ebike-picks"

const SOURCES = new Set<unknown>(["lyft", "website", "counts"])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

const toBike = (value: unknown): CycleHireEBike[] => {
  if (!isRecord(value)) return []
  const { id, rangeMiles } = value
  if (id !== null && typeof id !== "string") return []
  return [
    {
      id,
      rangeMiles:
        typeof rangeMiles === "number" && Number.isFinite(rangeMiles)
          ? rangeMiles
          : null,
    },
  ]
}

/**
 * E-bike data per dock from a /api/board/v1/dock-ebikes answer. A failure or
 * an unexpected body gives an empty map, so the Board quietly shows counts.
 */
export const dockEBikeMapFromResult = (
  result: unknown
): CycleHireDockEBikeMap => {
  if (!isRecord(result) || result.ok !== true || !Array.isArray(result.data)) {
    return {}
  }
  const map: Record<string, CycleHireDockEBikes> = {}
  for (const row of result.data as unknown[]) {
    if (
      !isRecord(row) ||
      typeof row.bikePointId !== "string" ||
      !SOURCES.has(row.source) ||
      !Array.isArray(row.eBikes)
    ) {
      continue
    }
    map[row.bikePointId] = {
      source: row.source as CycleHireDockEBikes["source"],
      eBikes: (row.eBikes as unknown[]).flatMap(toBike),
    }
  }
  return map
}
