import type { StationAbbreviationTier } from "@/lib/tfl/station-abbreviations"

type Choice = { id: string; tier: StationAbbreviationTier }
const choices = new Map<symbol, Choice>()
const listeners = new Set<() => void>()
let snapshot: ReadonlyMap<string, StationAbbreviationTier> = new Map()

export const subscribeSearchNames = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const getSearchNames = () => snapshot
const empty = new Map<string, StationAbbreviationTier>()
export const getServerSearchNames = () => empty

export const setSearchName = (owner: symbol, choice?: Choice) => {
  const previous = choices.get(owner)
  if (previous?.id === choice?.id && previous?.tier === choice?.tier) return
  if (choice) choices.set(owner, choice)
  else choices.delete(owner)
  const next = new Map<string, StationAbbreviationTier>()
  for (const { id, tier } of choices.values()) next.set(id, tier)
  snapshot = next
  listeners.forEach((listener) => listener())
}
