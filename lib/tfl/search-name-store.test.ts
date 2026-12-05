import assert from "node:assert/strict"
import { beforeEach, describe, it } from "node:test"
import {
  forgetStopNames,
  getSearchNames,
  keepStopName,
  linkStopIds,
  stopNameOf,
  subscribeSearchNames,
} from "@/components/board/customise/search-name-store"

const oxford = "Oxford Circus Station / Regent Street"

describe("search name store: one painted name per stop", () => {
  beforeEach(() => forgetStopNames())

  it("keeps a painted name after the row that painted it unmounts", () => {
    const row = Symbol("search row")
    keepStopName(["490000173RF"], { name: oxford, lines: ["Oxford Circus Stn /", "Regent St"] }, row)
    // Nothing removes it: the search sheet closing leaves the name for the chosen rows.
    assert.equal(stopNameOf(["490000173RF"])?.text, "Oxford Circus Stn / Regent St")
    assert.deepEqual(stopNameOf(["490000173RF"])?.lines, ["Oxford Circus Stn /", "Regent St"])
    assert.equal(getSearchNames().byId.get("490000173RF"), "Oxford Circus Stn / Regent St")
  })

  it("lets the first view decide: a later view's fit never replaces it", () => {
    const first = Symbol("chosen row")
    const later = Symbol("search row")
    keepStopName(["490000173RC"], { name: oxford, lines: ["Oxford Circus Stn / Regent St"] }, first)
    const kept = keepStopName(["490000173RC"], { name: oxford, lines: ["Oxford Circus Station /", "Regent Street"] }, later)
    assert.equal(kept?.text, "Oxford Circus Stn / Regent St")
    assert.equal(stopNameOf(["490000173RC"])?.owner, first)
  })

  it("lets the view that chose a name refit it (its own box was resized)", () => {
    const row = Symbol("chosen row")
    keepStopName(["490000173RG"], { name: oxford, lines: ["Oxford Circus Stn / Regent St"] }, row)
    keepStopName(["490000173RG"], { name: oxford, lines: ["Oxford Circus Station /", "Regent Street"] }, row)
    assert.equal(stopNameOf(["490000173RG"])?.text, "Oxford Circus Station / Regent Street")
  })

  it("resolves a station's hub and station ids to one entry", () => {
    const row = Symbol("search row")
    // The search row knows the hub id and the station id; the chosen row only the station id.
    keepStopName(["HUBOXC", "940GZZLUOXC"], { name: "Oxford Circus", lines: ["Oxford Circus"] }, row)
    assert.equal(stopNameOf(["940GZZLUOXC"])?.text, "Oxford Circus")
    assert.equal(stopNameOf(["HUBOXC"])?.text, "Oxford Circus")
    // Ids match without case.
    assert.equal(stopNameOf(["940gzzluoxc"])?.text, "Oxford Circus")
    assert.equal(getSearchNames().byId.get("HUBOXC"), "Oxford Circus")
  })

  it("joins entries kept under ids that are later linked, keeping the earlier name", () => {
    keepStopName(["940GZZLUVIC"], { name: "Victoria", lines: ["Victoria"] }, Symbol("a"))
    keepStopName(["HUBVIC"], { name: "Victoria", lines: ["Victoria Stn"] }, Symbol("b"))
    linkStopIds(["940GZZLUVIC", "HUBVIC"])
    assert.equal(stopNameOf(["HUBVIC"])?.text, "Victoria")
    assert.equal(stopNameOf(["940GZZLUVIC"]), stopNameOf(["HUBVIC"]))
  })

  it("finds a name kept under an alias once the reader links its own ids", () => {
    keepStopName(["HUBBDS", "940GZZLUBND"], { name: "Bond Street", lines: ["Bond St"] }, Symbol("row"))
    // A configured row with its station id and a member id the search row did not know.
    linkStopIds(["940GZZLUBND", "910GBONDST"])
    assert.equal(stopNameOf(["910GBONDST"])?.text, "Bond St")
  })

  it("tells subscribers when a name is kept, and not for a repeat", () => {
    let calls = 0
    const stop = subscribeSearchNames(() => { calls += 1 })
    const row = Symbol("row")
    keepStopName(["490000173RF"], { name: oxford, lines: ["Oxford Circus Stn / Regent St"] }, row)
    keepStopName(["490000173RF"], { name: oxford, lines: ["Oxford Circus Stn / Regent St"] }, row)
    stop()
    assert.equal(calls, 1)
  })

  it("ignores an empty fit", () => {
    assert.equal(keepStopName(["490000173RF"], { name: oxford, lines: [" "] }, Symbol("row")), undefined)
    assert.equal(stopNameOf(["490000173RF"]), undefined)
  })
})
