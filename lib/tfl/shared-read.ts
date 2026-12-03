const pending = new Map<string, Promise<unknown>>()

const RETRY_MS = 600

/**
 * One in-flight read per key, shared by every caller. An effect that re-runs
 * while the read is out (Strict Mode, Fast Refresh, a remount) gets the same
 * answer instead of dropping it and asking again. A read that throws (a
 * dropped connection, or a server action the dev server lost in a recompile)
 * is tried once more, then the key is read afresh by the next caller.
 */
export const sharedRead = <T>(key: string, read: () => Promise<T>): Promise<T> => {
  const known = pending.get(key) as Promise<T> | undefined
  if (known) return known
  const shared = read()
    .catch(() => new Promise((wait) => setTimeout(wait, RETRY_MS)).then(read))
    .finally(() => pending.delete(key))
  pending.set(key, shared)
  return shared
}
