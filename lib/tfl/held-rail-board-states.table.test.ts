import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  arrivalsHeldTiles,
  resolveArrivalsHold,
  resolveHeldBounds,
  type ArrivalsHold,
  type ArrivalsHeldTile,
} from "@/lib/tfl/arrivals-empty"
import {
  nextDualPathArrivalsState,
  type DualPathArrivalsEvent,
  type DualPathArrivalsFetchState,
} from "@/lib/tfl/dual-path-arrivals"

const states = ["idle", "first-fetch", "failed", "loaded"] as const
const events = ["choose-stop", "clear-stop", "success-rows", "success-empty", "fail", "rate-limited", "refresh"] as const
type State = (typeof states)[number]
type Event = (typeof events)[number]
type Model = DualPathArrivalsFetchState<number> & {
  stop: boolean
  /** A fetch has succeeded for this stop, so fetchedAt is set. */
  loaded: boolean
}
type Expected = {
  next: State
  hold: ArrivalsHold
  tiles: ArrivalsHeldTile[] | null
  bounds: { loaded: number; unloaded: number } | null
}

const rows = (count: number) => Array.from({ length: count }, (_, index) => index)
const model = (
  stop: boolean,
  state: Partial<DualPathArrivalsFetchState<number>>
): Model => {
  const fetch = {
    data: [],
    loadedData: [],
    pollError: null,
    loading: true,
    fetchedAt: null,
    rateLimited: false,
    ...state,
  }
  return { ...fetch, stop, loaded: fetch.fetchedAt !== null }
}

const initial: Record<State, Model> = {
  idle: model(false, { loading: false }),
  "first-fetch": model(true, {}),
  failed: model(true, { loading: false, pollError: "Failed to load arrivals." }),
  loaded: model(true, { loading: false, data: rows(3), loadedData: rows(3), fetchedAt: 1 }),
}

const eventFor = (state: Model, event: Event): DualPathArrivalsEvent<number> | null => {
  if (event === "choose-stop") return { type: "stop-changed", hasStop: true, invalid: false }
  if (event === "clear-stop") return { type: "stop-changed", hasStop: false, invalid: false }
  if (event === "refresh") return { type: "refresh" }
  // A cleared stop has no active poll; cancelled results cannot update it.
  if (!state.stop) return null
  if (event === "fail") return { type: "failure", message: "Failed to load arrivals." }
  if (event === "rate-limited") return { type: "rate-limited", message: "Rate limited." }
  return {
    type: "success",
    arrivals: rows(event === "success-rows" ? 3 : 0),
    fetchedAt: 2,
  }
}

// Runs the same transitions as hooks/use-dual-path-arrivals.ts.
const step = (state: Model, event: Event): Model => {
  const fetchEvent = eventFor(state, event)
  if (!fetchEvent) return state
  const next = nextDualPathArrivalsState(state, fetchEvent)
  const stop =
    event === "choose-stop" ? true : event === "clear-stop" ? false : state.stop
  return { ...next, stop, loaded: next.fetchedAt !== null }
}

// The hook masks its internal loading flag when there is no stop.
const flags = (state: Model) => ({
  loading: state.stop && state.loading,
  failed: state.stop && state.pollError !== null,
  rowCount: state.stop ? state.loadedData.length : 0,
  loaded: state.stop && state.loaded,
})
const kind = (state: Model): State => {
  if (!state.stop) return "idle"
  if (state.pollError !== null) return "failed"
  return state.loaded ? "loaded" : "first-fetch"
}

const idle: Expected = { next: "idle", hold: null, tiles: null, bounds: null }
const loading: Expected = { next: "first-fetch", hold: "loading", tiles: ["skeleton", "skeleton", "skeleton"], bounds: { loaded: 1, unloaded: 2 } }
const failed: Expected = { next: "failed", hold: "failed", tiles: ["note", "dash", "dash"], bounds: { loaded: 1, unloaded: 2 } }
const loaded: Expected = { next: "loaded", hold: null, tiles: null, bounds: null }

const table: Record<State, Record<Event, Expected>> = {
  idle: { "choose-stop": loading, "clear-stop": idle, "success-rows": idle, "success-empty": idle, fail: idle, "rate-limited": idle, refresh: idle },
  "first-fetch": { "choose-stop": loading, "clear-stop": idle, "success-rows": loaded, "success-empty": loaded, fail: failed, "rate-limited": failed, refresh: loading },
  failed: { "choose-stop": loading, "clear-stop": idle, "success-rows": loaded, "success-empty": loaded, fail: failed, "rate-limited": failed, refresh: failed },
  loaded: { "choose-stop": loading, "clear-stop": idle, "success-rows": loaded, "success-empty": loaded, fail: failed, "rate-limited": failed, refresh: loaded },
}

const emptyGroup = { bounds: [], hasInformation: false }

type Fetch = DualPathArrivalsFetchState<number>

/**
 * Fetch fields each transition must leave behind, written from the rules
 * rather than read back from the transition: a refresh keeps every field and
 * starts loading; a success stores its rows, stops loading and clears errors;
 * a failure or rate limit drops the current rows but keeps the loaded ones.
 */
const expectedFetch = (before: Model, event: Event): Fetch => {
  const kept: Fetch = {
    data: before.data,
    loadedData: before.loadedData,
    pollError: before.pollError,
    loading: before.loading,
    fetchedAt: before.fetchedAt,
    rateLimited: before.rateLimited,
  }
  if (event === "choose-stop") {
    return { data: [], loadedData: [], pollError: null, loading: true, fetchedAt: null, rateLimited: false }
  }
  if (event === "clear-stop") {
    return { data: [], loadedData: [], pollError: null, loading: false, fetchedAt: null, rateLimited: false }
  }
  if (event === "refresh") return { ...kept, loading: true }
  // Results for a cleared stop are cancelled and cannot update it.
  if (!before.stop) return kept
  if (event === "success-rows" || event === "success-empty") {
    const arrivals = rows(event === "success-rows" ? 3 : 0)
    return { data: arrivals, loadedData: arrivals, pollError: null, loading: false, fetchedAt: 2, rateLimited: false }
  }
  return {
    ...kept,
    data: [],
    pollError: event === "fail" ? "Failed to load arrivals." : "Rate limited.",
    loading: false,
    rateLimited: event === "rate-limited",
  }
}

describe("held rail board state table", () => {
  it("has every state and event", () => {
    for (const state of states) {
      assert.ok(Object.hasOwn(table, state), `${state} / all events missing. Fix: add the cell to the table`)
    }
    assert.deepEqual(Object.keys(table).sort(), [...states].sort(), "State keys differ. Fix: add the cell to the table")
    for (const state of states) {
      for (const event of events) {
        assert.ok(Object.hasOwn(table[state], event), `${state} / ${event} missing. Fix: add the cell to the table`)
      }
      assert.deepEqual(Object.keys(table[state]).sort(), [...events].sort(), `${state} event keys differ. Fix: add the cell to the table`)
    }
  })

  for (const state of states) {
    for (const event of events) {
      it(`${state} / ${event}`, () => {
        const next = step(initial[state], event)
        const expected = table[state][event]
        const label = `${state} / ${event}`
        assert.equal(kind(next), expected.next, `${label}: next state`)
        const hold = resolveArrivalsHold(flags(next))
        assert.equal(hold, expected.hold, `${label}: hold`)
        if (hold !== null) {
          assert.deepEqual(arrivalsHeldTiles(hold, 3), expected.tiles, `${label}: tiles`)
          const heldBounds = resolveHeldBounds(emptyGroup, {
            loaded: flags(next).loaded,
            pageSize: 3,
          }).length
          assert.ok(expected.bounds, `${label}: bounds expected`)
          assert.equal(
            heldBounds,
            flags(next).loaded ? expected.bounds?.loaded : expected.bounds?.unloaded,
            `${label}: bounds`
          )
        }
        if (kind(next) === "failed") assert.equal(hold, "failed", `${label}: failed holds`)
        if (kind(next) === "first-fetch") {
          assert.equal(hold, "loading", `${label}: first fetch holds`)
          assert.equal(next.loaded, false, `${label}: nothing loaded`)
          assert.equal(next.loadedData.length, 0, `${label}: no rows`)
        }
        if (kind(next) === "loaded") assert.notEqual(hold, "loading", `${label}: loaded never holds loading`)
        if (event === "choose-stop" || event === "clear-stop") {
          assert.equal(next.data.length, 0, `${label}: current rows reset`)
          assert.equal(next.loadedData.length, 0, `${label}: old rows reset`)
          assert.equal(next.loaded, false, `${label}: loaded reset`)
        }
        if (state === "loaded" && (event === "fail" || event === "rate-limited")) {
          assert.deepEqual(next.loadedData, initial.loaded.loadedData, `${label}: footprint retained`)
        }
        const fetch: Fetch = {
          data: next.data,
          loadedData: next.loadedData,
          pollError: next.pollError,
          loading: next.loading,
          fetchedAt: next.fetchedAt,
          rateLimited: next.rateLimited,
        }
        assert.deepEqual(fetch, expectedFetch(initial[state], event), `${label}: fetch fields`)
        if (event === "refresh" && state === "loaded") {
          assert.equal(next.data.length, 3, `${label}: refresh keeps the rows on screen`)
          assert.equal(next.loading, true, `${label}: refresh shows it is refreshing`)
        }
        if (initial[state].stop && (event === "success-rows" || event === "success-empty")) {
          assert.equal(next.loading, false, `${label}: success stops loading`)
          assert.deepEqual(next.data, rows(event === "success-rows" ? 3 : 0), `${label}: success stores its rows`)
        }
        if (initial[state].stop && event === "rate-limited") {
          assert.equal(next.rateLimited, true, `${label}: rate limit recorded`)
        }
      })
    }
  }

  it("retains failed and loaded footprints through retries and empty successes", () => {
    for (const rows of [0, 3]) {
      const success = step(initial["first-fetch"], rows ? "success-rows" : "success-empty")
      const retry = step(success, "refresh")
      assert.equal(resolveArrivalsHold(flags(retry)), null, `loaded ${rows} rows / refresh`)
      const failure = step(success, "fail")
      assert.equal(failure.data.length, 0)
      assert.equal(failure.loadedData.length, rows)
      assert.equal(failure.loaded, true)
      const failedRetry = step(failure, "refresh")
      assert.equal(resolveArrivalsHold(flags(failedRetry)), "failed", `failed ${rows} rows / refresh`)
      assert.equal(failedRetry.loadedData.length, rows)
    }
    const limited = step(initial.loaded, "rate-limited")
    assert.deepEqual(limited.data, [], "loaded / rate-limited: current rows cleared")
    assert.deepEqual(limited.loadedData, rows(3), "loaded / rate-limited: footprint kept")
    const recovered = step(limited, "success-rows")
    assert.equal(recovered.rateLimited, false, "rate-limited / success-rows: rate limit cleared")
    const limitedThenFailed = step(limited, "fail")
    assert.equal(limitedThenFailed.rateLimited, false, "rate-limited / fail: rate limit cleared")
    const limitedThenCleared = step(limited, "clear-stop")
    assert.equal(limitedThenCleared.rateLimited, false, "rate-limited / clear-stop: rate limit cleared")
    assert.equal(recovered.loading, false, "rate-limited / success-rows: loading stopped")
    const failedRetry = step(initial.failed, "refresh")
    assert.equal(resolveArrivalsHold(flags(failedRetry)), "failed", "failed without loaded data / refresh")
  })
})
