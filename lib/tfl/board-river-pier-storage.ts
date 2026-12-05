export const BOARD_RIVER_PIER_STORAGE_KEY = "tfl-board-river-piers.v1"

const storage = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage
  } catch {
    return null
  }
}

const readAll = (): Record<string, string> => {
  try {
    const raw = storage()?.getItem(BOARD_RIVER_PIER_STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== ""
      )
    )
  } catch {
    return {}
  }
}

/** Last name the pier catalogue gave this pier, for when the catalogue is not to hand. */
export const readStoredRiverPierName = (id: string): string | undefined => readAll()[id]

export const writeStoredRiverPierNames = (piers: readonly { id: string; name: string }[]): void => {
  if (piers.length === 0) return
  try {
    const records = readAll()
    let changed = false
    for (const { id, name } of piers) {
      if (!id || !name || records[id] === name) continue
      records[id] = name
      changed = true
    }
    if (changed) storage()?.setItem(BOARD_RIVER_PIER_STORAGE_KEY, JSON.stringify(records))
  } catch {
    // The live catalogue remains available when storage is unavailable.
  }
}
