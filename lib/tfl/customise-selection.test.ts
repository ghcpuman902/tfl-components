import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  customiseSelectionReducer as reduce,
  EMPTY_SELECTION,
  routesOf,
  type CustomiseSelection,
} from "./customise-selection"

const chosen: CustomiseSelection = {
  ...EMPTY_SELECTION,
  ids: ["A", "B"],
  routes: { A: ["15"] },
}

describe("Customise selection", () => {
  it("toggles: the first click adds at the end, the second removes", () => {
    const added = reduce(chosen, { type: "toggle", id: "C" })
    assert.deepEqual(added.ids, ["A", "B", "C"])
    assert.deepEqual(reduce(added, { type: "toggle", id: "C" }).ids, ["A", "B"])
  })

  it("adding a chosen stop again changes nothing", () => {
    assert.equal(reduce(chosen, { type: "add", id: "A" }), chosen)
  })

  it("routes belong to one stop", () => {
    const next = reduce(chosen, { type: "setRoutes", id: "B", routes: ["100"] })
    assert.deepEqual(next.routes, { A: ["15"], B: ["100"] })
    const all = reduce(next, { type: "setRoutes", id: "B", routes: undefined })
    assert.deepEqual(all.routes, { A: ["15"] })
  })

  it("a stop chosen again gets its routes back, at the end of the list", () => {
    const without = reduce(chosen, { type: "toggle", id: "A" })
    assert.equal(routesOf(without.routes, "A"), undefined)
    const back = reduce(without, { type: "toggle", id: "A" })
    assert.deepEqual(back.ids, ["B", "A"])
    assert.deepEqual(routesOf(back.routes, "A"), ["15"])
  })

  it("a new stop shows every route", () => {
    const next = reduce(chosen, { type: "add", id: "C" })
    assert.equal(routesOf(next.routes, "C"), undefined)
  })

  it("reorders without touching routes, and ignores unknown ids", () => {
    const moved = reduce(chosen, { type: "place", id: "B", index: 0 })
    assert.deepEqual(moved.ids, ["B", "A"])
    assert.equal(moved.routes, chosen.routes)
    assert.equal(reduce(chosen, { type: "place", id: "Z", index: 0 }), chosen)
  })

  it("does not read inherited keys as routes", () => {
    assert.equal(routesOf({}, "constructor"), undefined)
  })
})
