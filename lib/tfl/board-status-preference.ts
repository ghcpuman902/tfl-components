export const STATUS_ORDER_STORAGE_KEY = "tfl-board-status-order.v1"

export const readSavedStatusOrder = (): string[] | null => {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(STATUS_ORDER_STORAGE_KEY)
    if (raw === null) return null
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) && value.every((id) => typeof id === "string")
      ? value
      : null
  } catch {
    return null
  }
}

export const saveStatusOrder = (ids: readonly string[]): void => {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(STATUS_ORDER_STORAGE_KEY, JSON.stringify(ids))
  } catch {
    // Storage can be unavailable or full.
  }
}

export const clearSavedStatusOrder = (): void => {
  if (typeof window === "undefined") return
  try {
    window.localStorage.removeItem(STATUS_ORDER_STORAGE_KEY)
  } catch {
    // Storage can be unavailable.
  }
}
