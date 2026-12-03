/**
 * What a Customise mode has chosen: one ordered list of ids, and for buses the
 * routes shown at each stop. Map, list and search all read this one state.
 * Pure: no React / browser.
 */

/** Routes shown at a stop, in board order. A stop with no entry shows them all. */
export type StopRoutes = Readonly<Record<string, readonly string[]>>

export type CustomiseSelection = {
  ids: readonly string[]
  routes: StopRoutes
  /** Routes of stops taken off in this visit, put back if the stop returns. */
  removedRoutes: StopRoutes
}

export type CustomiseSelectionAction =
  | { type: "toggle"; id: string }
  | { type: "add"; id: string }
  | { type: "remove"; id: string }
  | { type: "place"; id: string; index: number }
  | { type: "setRoutes"; id: string; routes: readonly string[] | undefined }

export const EMPTY_SELECTION: CustomiseSelection = {
  ids: [],
  routes: {},
  removedRoutes: {},
}

/** Ids can come from a link, so never read past the record's own keys. */
export const routesOf = (
  routes: StopRoutes | undefined,
  id: string
): readonly string[] | undefined =>
  routes && Object.hasOwn(routes, id) && routes[id]!.length > 0
    ? routes[id]
    : undefined

export const withRoutes = (
  routes: StopRoutes,
  id: string,
  next: readonly string[] | undefined
): StopRoutes =>
  Object.fromEntries([
    ...Object.entries(routes).filter(([key]) => key !== id),
    ...(next && next.length > 0 ? [[id, [...next]] as const] : []),
  ])

const add = (state: CustomiseSelection, id: string): CustomiseSelection =>
  !id || state.ids.includes(id)
    ? state
    : {
        ids: [...state.ids, id],
        routes: withRoutes(
          state.routes,
          id,
          routesOf(state.removedRoutes, id) ?? routesOf(state.routes, id)
        ),
        removedRoutes: withRoutes(state.removedRoutes, id, undefined),
      }

const remove = (state: CustomiseSelection, id: string): CustomiseSelection =>
  !state.ids.includes(id)
    ? state
    : {
        ids: state.ids.filter((item) => item !== id),
        routes: withRoutes(state.routes, id, undefined),
        removedRoutes: withRoutes(
          state.removedRoutes,
          id,
          routesOf(state.routes, id)
        ),
      }

export const customiseSelectionReducer = (
  state: CustomiseSelection,
  action: CustomiseSelectionAction
): CustomiseSelection => {
  const id = action.id.trim()
  if (action.type === "add") return add(state, id)
  if (action.type === "remove") return remove(state, id)
  if (action.type === "toggle")
    return state.ids.includes(id) ? remove(state, id) : add(state, id)
  if (!state.ids.includes(id)) return state
  if (action.type === "setRoutes")
    return { ...state, routes: withRoutes(state.routes, id, action.routes) }
  const ids = state.ids.filter((item) => item !== id)
  ids.splice(Math.max(0, Math.min(action.index, ids.length)), 0, id)
  return { ...state, ids }
}
