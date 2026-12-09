import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  arrivalsHeldTiles,
  resolveArrivalsHold,
  resolveHeldBounds,
  type ArrivalsHold,
  type ArrivalsHeldTile,
} from "@/lib/tfl/arrivals-empty"

const states = ["idle", "first-fetch", "failed", "loaded"] as const
const events = ["choose-stop", "clear-stop", "success-rows", "success-empty", "fail", "refresh"] as const
type State = (typeof states)[number]
type Event = (typeof events)[number]
type Model = {
  stop: boolean
  loading: boolean
  failed: boolean
  data: number
  loadedData: number
  loaded: boolean
}
type Expected = {
  next: State
  hold: ArrivalsHold
  tiles: ArrivalsHeldTile[] | null
  bounds: { loaded: number; unloaded: number } | null
}

const initial: Record<State, Model> = {
  idle: { stop: false, loading: false, failed: false, data: 0, loadedData: 0, loaded: false },
  "first-fetch": { stop: true, loading: true, failed: false, data: 0, loadedData: 0, loaded: false },
  failed: { stop: true, loading: false, failed: true, data: 0, loadedData: 0, loaded: false },
  loaded: { stop: true, loading: false, failed: false, data: 3, loadedData: 3, loaded: true },
}

// Mirrors the reset, refresh and fetch setters in hooks/use-dual-path-arrivals.ts.
// A cleared stop has no active poll; cancelled results cannot update it.
const step = (state: Model, event: Event): Model => {
  if (event === "choose-stop") return { ...initial["first-fetch"] }
  if (event === "clear-stop") return { ...initial.idle }
  if (event === "refresh") return { ...state, loading: true }
  if (!state.stop) return state
  if (event === "fail") return { ...state, loading: false, failed: true, data: 0 }
  const rows = event === "success-rows" ? 3 : 0
  return { ...state, loading: false, failed: false, data: rows, loadedData: rows, loaded: true }
}

// The hook masks its internal loading flag when there is no stop.
const flags = (state: Model) => ({
  loading: state.stop && state.loading,
  failed: state.stop && state.failed,
  rowCount: state.stop ? state.loadedData : 0,
  loaded: state.stop && state.loaded,
})
const kind = (state: Model): State => {
  if (!state.stop) return "idle"
  if (state.failed) return "failed"
  return state.loaded ? "loaded" : "first-fetch"
}

const idle: Expected = { next: "idle", hold: null, tiles: null, bounds: null }
const loading: Expected = { next: "first-fetch", hold: "loading", tiles: ["skeleton", "skeleton", "skeleton"], bounds: { loaded: 1, unloaded: 2 } }
const failed: Expected = { next: "failed", hold: "failed", tiles: ["note", "dash", "dash"], bounds: { loaded: 1, unloaded: 2 } }
const loaded: Expected = { next: "loaded", hold: null, tiles: null, bounds: null }

const table: Record<State, Record<Event, Expected>> = {
  idle: { "choose-stop": loading, "clear-stop": idle, "success-rows": idle, "success-empty": idle, fail: idle, refresh: idle },
  "first-fetch": { "choose-stop": loading, "clear-stop": idle, "success-rows": loaded, "success-empty": loaded, fail: failed, refresh: loading },
  failed: { "choose-stop": loading, "clear-stop": idle, "success-rows": loaded, "success-empty": loaded, fail: failed, refresh: failed },
  loaded: { "choose-stop": loading, "clear-stop": idle, "success-rows": loaded, "success-empty": loaded, fail: failed, refresh: loaded },
}

const emptyGroup = { bounds: [], hasInformation: false }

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
          assert.deepEqual({
            loaded: resolveHeldBounds(emptyGroup, { loaded: true, pageSize: 3 }).length,
            unloaded: resolveHeldBounds(emptyGroup, { loaded: false, pageSize: 3 }).length,
          }, expected.bounds, `${label}: bounds`)
        }
        if (kind(next) === "failed") assert.equal(hold, "failed", `${label}: failed holds`)
        if (kind(next) === "first-fetch") {
          assert.equal(hold, "loading", `${label}: first fetch holds`)
          assert.equal(next.loaded, false, `${label}: nothing loaded`)
          assert.equal(next.loadedData, 0, `${label}: no rows`)
        }
        if (kind(next) === "loaded") assert.notEqual(hold, "loading", `${label}: loaded never holds loading`)
        if (event === "choose-stop" || event === "clear-stop") {
          assert.equal(next.data, 0, `${label}: current rows reset`)
          assert.equal(next.loadedData, 0, `${label}: old rows reset`)
          assert.equal(next.loaded, false, `${label}: loaded reset`)
        }
        if (state === "loaded" && event === "fail") {
          assert.equal(next.loadedData, initial.loaded.loadedData, `${label}: footprint retained`)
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
      assert.equal(failure.data, 0)
      assert.equal(failure.loadedData, rows)
      assert.equal(failure.loaded, true)
      const failedRetry = step(failure, "refresh")
      assert.equal(resolveArrivalsHold(flags(failedRetry)), "failed", `failed ${rows} rows / refresh`)
      assert.equal(failedRetry.loadedData, rows)
    }
    const failedRetry = step(initial.failed, "refresh")
    assert.equal(resolveArrivalsHold(flags(failedRetry)), "failed", "failed without loaded data / refresh")
  })
})
