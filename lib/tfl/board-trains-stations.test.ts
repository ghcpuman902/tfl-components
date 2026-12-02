import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { createBoardSetupDraft } from "@/lib/tfl/board-setup-state"
import {
  draftWithStationPlaced,
  draftWithStationToggled,
  withMinimumFrame,
} from "@/lib/tfl/board-trains-stations"

const LINES: Record<string, string[]> = {
  A: ["victoria", "central"],
  B: ["jubilee"],
  C: ["victoria"],
}
const linesOf = (id: string) => LINES[id] ?? []
const nameOf = (id: string) => `Station ${id}`
const at = (stopId: string | null, more: string[], lineIds: string[]) => ({
  ...createBoardSetupDraft(),
  stopId,
  stopName: stopId ? nameOf(stopId) : null,
  moreStopIds: more,
  lineIds,
})

describe("draftWithStationToggled", () => {
  it("leaves a first pick and the last removal to the one-station pick", () => {
    assert.equal(draftWithStationToggled(at(null, [], []), "A", linesOf, nameOf), null)
    assert.equal(draftWithStationToggled(at("A", [], []), "A", linesOf, nameOf), null)
  })
  it("adds a station after the others and its lines to the one list", () => {
    const next = draftWithStationToggled(at("A", [], ["victoria", "central"]), "B", linesOf, nameOf)
    assert.deepEqual(next?.moreStopIds, ["B"])
    assert.deepEqual(next?.lineIds, ["victoria", "central", "jubilee"])
  })
  it("removing the first makes the next station first", () => {
    const next = draftWithStationToggled(at("A", ["B", "C"], ["victoria", "central", "jubilee"]), "A", linesOf, nameOf)
    assert.equal(next?.stopId, "B")
    assert.equal(next?.stopName, "Station B")
    assert.deepEqual(next?.moreStopIds, ["C"])
    assert.deepEqual(next?.lineIds, ["victoria", "jubilee"])
  })
  it("removes a later station and keeps lines another station serves", () => {
    const next = draftWithStationToggled(at("A", ["C"], ["victoria", "central"]), "C", linesOf, nameOf)
    assert.deepEqual(next?.moreStopIds, [])
    assert.deepEqual(next?.lineIds, ["victoria", "central"])
  })
})

describe("draftWithStationPlaced", () => {
  it("moving a later station to the top makes it the first", () => {
    const next = draftWithStationPlaced(at("A", ["B", "C"], []), "C", 0, nameOf)
    assert.equal(next.stopId, "C")
    assert.equal(next.stopName, "Station C")
    assert.deepEqual(next.moreStopIds, ["A", "B"])
  })
})

describe("withMinimumFrame", () => {
  it("gives one point about a kilometre each way, centred on it", () => {
    const box = withMinimumFrame({ west: -0.1, east: -0.1, south: 51.5, north: 51.5 })!
    assert.ok(box.east - box.west >= 0.0145 - 1e-9)
    assert.ok(box.north - box.south >= 0.009 - 1e-9)
    assert.ok(Math.abs((box.east + box.west) / 2 + 0.1) < 1e-9)
  })
  it("leaves a larger frame alone", () => {
    const big = { west: -0.2, east: -0.05, south: 51.4, north: 51.55 }
    assert.deepEqual(withMinimumFrame(big), big)
  })
  it("passes nothing through", () => {
    assert.equal(withMinimumFrame(null), undefined)
  })
})
