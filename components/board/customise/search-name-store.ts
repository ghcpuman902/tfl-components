import { busStopDisplayName } from "@/lib/tfl/display-name"

/**
 * The name a stop is painted with: its lines as the row that chose them broke
 * them, and those lines as one string. `owner` is the view that chose it.
 */
export type KeptStopName = {
  name: string
  lines: readonly string[]
  text: string
  owner?: symbol
}
type Snapshot = { byId: ReadonlyMap<string, string>; byName: ReadonlyMap<string, string> }
export const searchNameKey = (name: string) => busStopDisplayName(name).replace(/\s+/g, " ").trim().toLocaleLowerCase("en")

/** Ids are matched without case (TfL mixes `HUBOXC` and `HubOXC`). */
const norm = (id: string) => id.trim().toUpperCase()
/** Every id (a hub, its station, a stop) to the one entry it names. */
const keyOf = new Map<string, string>()
/** One painted name per entry, kept for the session: rows that unmount do not take it with them. */
const names = new Map<string, KeptStopName>()
const listeners = new Set<() => void>()
const empty: Snapshot = { byId: new Map(), byName: new Map() }
let snapshot: Snapshot = empty

export const subscribeSearchNames = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const getSearchNames = () => snapshot
export const getServerSearchNames = () => empty

const publish = () => {
  const byId = new Map<string, string>()
  const byName = new Map<string, string>()
  for (const [id, key] of keyOf) {
    const kept = names.get(key)
    if (kept) byId.set(id, kept.text)
  }
  for (const { name, text } of names.values()) byName.set(searchNameKey(name), text)
  snapshot = { byId, byName }
  listeners.forEach((listener) => listener())
}

/**
 * Ties ids that name one stop (a station's hub id and its own id) to one entry,
 * so a name kept under either is found under both. Returns the entry's key.
 */
export const linkStopIds = (ids: readonly string[]): string | undefined => {
  const all = [...new Set(ids.filter(Boolean).map(norm))]
  const [first] = all
  if (first === undefined) return undefined
  const keys = [...new Set(all.flatMap((id) => keyOf.get(id) ?? []))]
  const root = keys[0] ?? first
  let changed = false
  for (const other of keys.slice(1)) {
    for (const [id, key] of keyOf) if (key === other) keyOf.set(id, root)
    const kept = names.get(other)
    // The earlier choice stays: the root's own, else the merged one's.
    if (kept && !names.has(root)) names.set(root, kept)
    names.delete(other)
    changed = true
  }
  for (const id of all) {
    if (keyOf.get(id) === root) continue
    keyOf.set(id, root)
    changed = true
  }
  if (changed && names.has(root)) publish()
  return root
}

/** The name kept for any of these ids (they are one stop), if a row has painted one. */
export const stopNameOf = (ids: readonly string[]): KeptStopName | undefined => {
  for (const id of ids) {
    const key = keyOf.get(norm(id))
    const kept = key ? names.get(key) : undefined
    if (kept) return kept
  }
  return undefined
}

/**
 * Keeps what a row painted for a stop. The first row to paint a stop decides
 * its name for the session, so every later view shows the same text and no
 * row changes its name after it has painted. Only the row that chose it may
 * change it (its own box was resized). Returns the name now kept.
 */
export const keepStopName = (
  ids: readonly string[],
  choice: { name: string; lines: readonly string[] },
  owner?: symbol
): KeptStopName | undefined => {
  const key = linkStopIds(ids)
  if (!key) return undefined
  const lines = choice.lines.map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean)
  const text = lines.join(" ")
  if (!text) return names.get(key)
  const previous = names.get(key)
  if (previous && (previous.owner === undefined || previous.owner !== owner)) return previous
  if (previous && previous.text === text && previous.name === choice.name && previous.lines.join("\n") === lines.join("\n")) return previous
  const kept: KeptStopName = { name: choice.name, lines, text, owner }
  names.set(key, kept)
  publish()
  return kept
}

/** Tests only: start a fresh session. */
export const forgetStopNames = () => {
  keyOf.clear()
  names.clear()
  snapshot = empty
  listeners.forEach((listener) => listener())
}
