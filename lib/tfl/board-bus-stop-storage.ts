export const BOARD_BUS_STOP_STORAGE_KEY = "tfl-board-bus-stops.v1"

export type StoredBusStop = { name: string; letter?: string; groupCount: number }

const storage = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage
  } catch {
    return null
  }
}

const readAll = (): Record<string, StoredBusStop> => {
  try {
    const raw = storage()?.getItem(BOARD_BUS_STOP_STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    return Object.fromEntries(Object.entries(parsed).flatMap(([id, value]) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return []
      const { name, letter, groupCount } = value
      if (typeof name !== "string" || !name || (letter !== undefined && typeof letter !== "string") || typeof groupCount !== "number" || !Number.isSafeInteger(groupCount) || groupCount < 0) return []
      return [[id, { name, letter, groupCount }]]
    }))
  } catch {
    return {}
  }
}

export const readStoredBusStop = (id: string): StoredBusStop | undefined => readAll()[id]

export const writeStoredBusStop = (id: string, stop: StoredBusStop): void => {
  try {
    storage()?.setItem(BOARD_BUS_STOP_STORAGE_KEY, JSON.stringify({ ...readAll(), [id]: stop }))
  } catch {
    // The live lookup remains available when storage is unavailable.
  }
}

export const busSkeletonGroupCount = (known: number | undefined, stored: StoredBusStop | undefined): number =>
  known ?? stored?.groupCount ?? 2
