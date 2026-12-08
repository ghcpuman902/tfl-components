"use client"

import {
  loadExplorerArrivals,
  loadExplorerLineDetails,
} from "@/lib/tfl/explorer/explorer-detail-actions"
import type { ExplorerDirection } from "@/lib/tfl/explorer-url-state"

type Entry<T> = { promise: Promise<T>; expires: number }
const arrivals = new Map<
  string,
  Entry<Awaited<ReturnType<typeof loadExplorerArrivals>>>
>()
const lines = new Map<
  string,
  Entry<Awaited<ReturnType<typeof loadExplorerLineDetails>>>
>()

function cached<T>(
  cache: Map<string, Entry<T>>,
  key: string,
  load: () => Promise<T>
): Promise<T> {
  const entry = cache.get(key)
  if (entry && entry.expires > Date.now()) return entry.promise
  cache.delete(key)
  const promise = load()
  cache.set(key, { promise, expires: Date.now() + 60_000 })
  if (cache.size > 100) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  void promise.catch(() => {
    if (cache.get(key)?.promise === promise) cache.delete(key)
  })
  return promise
}

export const getExplorerArrivalsPromise = (
  domain: "tube-rail" | "bus" | "river",
  id: string
) => cached(arrivals, `${domain}/${id}`, () => loadExplorerArrivals(domain, id))

export const getExplorerLineDetailsPromise = (
  domain: "tube-rail" | "bus" | "river",
  id: string,
  direction: ExplorerDirection
) =>
  cached(lines, `${domain}/${id}/${direction}`, () =>
    loadExplorerLineDetails(domain, id, direction)
  )
