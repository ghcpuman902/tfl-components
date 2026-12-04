import { busStopDisplayName } from "@/lib/tfl/display-name"

/** What a search row painted for a stop name ("" when it shows the whole name). */
type Choice = { id: string; name: string; text: string }
type Snapshot = { byId: ReadonlyMap<string, string>; byName: ReadonlyMap<string, string> }
export const searchNameKey = (name: string) => busStopDisplayName(name).replace(/\s+/g, " ").trim().toLocaleLowerCase("en")
const choices = new Map<symbol, Choice>()
const listeners = new Set<() => void>()
let snapshot: Snapshot = { byId: new Map(), byName: new Map() }

export const subscribeSearchNames = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const getSearchNames = () => snapshot
const empty: Snapshot = { byId: new Map(), byName: new Map() }
export const getServerSearchNames = () => empty

/**
 * One naming decision per stop: the row's painted text is what the map label of the same stop (by
 * id, else by full name) shows, so a row and a label never disagree on "Stn" or "St".
 */
export const setSearchName = (owner: symbol, choice?: Choice) => {
  const previous = choices.get(owner)
  if (previous?.id === choice?.id && previous?.text === choice?.text && previous?.name === choice?.name) return
  if (choice) choices.set(owner, choice)
  else choices.delete(owner)
  const byId = new Map<string, string>()
  const byName = new Map<string, string>()
  for (const { id, name, text } of choices.values()) {
    byId.set(id, text)
    byName.set(searchNameKey(name), text)
  }
  snapshot = { byId, byName }
  listeners.forEach((listener) => listener())
}
