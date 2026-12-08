export const BOARD_BUS_STOP_STORAGE_KEY = "tfl-board-bus-stops.v1"

export type StoredBusStop = { name: string; letter?: string; groupCount?: number }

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
      const { name, letter, liveGroupCount } = value
      if (typeof name !== "string" || !name || (letter !== undefined && typeof letter !== "string")) return []
      const groupCount = typeof liveGroupCount === "number" && Number.isSafeInteger(liveGroupCount) && liveGroupCount >= 1 ? Math.min(liveGroupCount, 32) : undefined
      return [[id, { name, letter, groupCount }]]
    }))
  } catch {
    return {}
  }
}

export const readStoredBusStop = (id: string): StoredBusStop | undefined => readAll()[id]

export const writeStoredBusStop = (id: string, stop: StoredBusStop): void => {
  try {
    const records = readAll()
    records[id] = { ...records[id], ...stop }
    const saved = Object.fromEntries(Object.entries(records).map(([key, value]) =>
      [key, { name: value.name, letter: value.letter, liveGroupCount: value.groupCount }]
    ))
    storage()?.setItem(BOARD_BUS_STOP_STORAGE_KEY, JSON.stringify(saved))
  } catch {
    // The live lookup remains available when storage is unavailable.
  }
}

export const busSkeletonGroupCount = (stored: StoredBusStop | undefined): number | undefined => stored?.groupCount

export const writeLiveBusGroupCount = (id: string, groupCount: number, loaded: boolean): void => {
  if (!loaded || !Number.isSafeInteger(groupCount) || groupCount < 1) return
  const stop = readStoredBusStop(id)
  if (stop) writeStoredBusStop(id, { ...stop, groupCount: Math.min(groupCount, 32) })
}
