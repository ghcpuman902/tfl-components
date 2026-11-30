/**
 * Accumulate-only store of map points, keyed by stop id.
 * Once a point has been loaded it is never evicted; the viewport may
 * filter what is drawn, but it must not drop the point from the store.
 */
export type StoredPoint = { id: string }

export const mergePointStore = <T extends StoredPoint>(
  store: Map<string, T>,
  incoming: readonly T[]
): number => {
  let added = 0
  for (const point of incoming) {
    if (!store.has(point.id)) added += 1
    store.set(point.id, point)
  }
  return added
}

export const pointStoreValues = <T extends StoredPoint>(
  store: Map<string, T>
): T[] => [...store.values()]

/** Every id already seen is still in the store after each merge. */
export const storeHasEverySeenId = <T extends StoredPoint>(
  frames: readonly (readonly T[])[]
): boolean => {
  const store = new Map<string, T>()
  const seen = new Set<string>()
  for (const frame of frames) {
    for (const point of frame) seen.add(point.id)
    mergePointStore(store, frame)
    for (const id of seen) {
      if (!store.has(id)) return false
    }
  }
  return true
}

export const estimateStoreBytes = <T extends StoredPoint>(
  store: Map<string, T>
): number => {
  let bytes = 0
  for (const point of store.values()) {
    bytes += JSON.stringify(point).length * 2
  }
  return bytes
}
