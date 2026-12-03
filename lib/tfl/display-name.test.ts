import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { tidyDisplayName, withTidyNames, shortStationName, busStopDisplayName } from "@/lib/tfl/display-name"

describe("tidyDisplayName", () => {
  it("drops the space before a comma in a dock name", () => {
    assert.equal(tidyDisplayName("Tower Gardens , Tower"), "Tower Gardens, Tower")
    assert.equal(tidyDisplayName("Albert Gate  ; Hyde Park"), "Albert Gate; Hyde Park")
  })
  it("leaves clean names, abbreviations and slashes alone", () => {
    for (const name of [
      "Crosswall, Tower",
      "St. Katharine's Way, Tower",
      "Tower of London / Tower Hill Station",
      "Heathrow Terminals 2 & 3",
    ])
      assert.equal(tidyDisplayName(name), name)
  })
  it("keeps the part TfL cut mid-word at its 40-character cap", () => {
    assert.equal(
      tidyDisplayName("Oxford Circus Station  / Great Titchfiel"),
      "Oxford Circus Station / Great Titchfiel"
    )
    // Shorter names keep every part.
    assert.equal(
      tidyDisplayName("Oxford Circus Station / Regent Street"),
      "Oxford Circus Station / Regent Street"
    )
  })
  it("tidies the Board's dock names for display and keeps ids and counts", () => {
    const clean = { id: "BikePoints_2", name: "Crosswall, Tower", bikes: 10 }
    const docks = [{ id: "BikePoints_1", name: "Tower Gardens , Tower", bikes: 11 }, clean]
    const shown = withTidyNames(docks)
    assert.deepEqual(shown[0], { id: "BikePoints_1", name: "Tower Gardens, Tower", bikes: 11 })
    assert.equal(shown[1], clean)
    assert.equal(docks[0]!.name, "Tower Gardens , Tower")
  })
  it("shortens a station's map label by its mode word only", () => {
    assert.equal(shortStationName("Tower Hill Underground Station"), "Tower Hill")
    assert.equal(shortStationName("Tower Gateway DLR Station"), "Tower Gateway")
    assert.equal(shortStationName("Aldgate Underground Station"), "Aldgate")
    assert.equal(shortStationName("Shadwell Overground Station"), "Shadwell")
    // No mode word: the name is what TfL calls the place (a bus stop, a pier, a street).
    assert.equal(shortStationName("Waterloo Station"), "Waterloo Station")
    assert.equal(shortStationName("Station Road"), "Station Road")
    assert.equal(shortStationName("Underground Station"), "Underground Station")
  })
})

describe("busStopDisplayName", () => {
  it("expands Stn and preserves slash parts including TfL's 40-character cuts", () => {
    for (const [raw, expected] of [
      ["Oxford Circus Stn / Margaret Street", "Oxford Circus Station / Margaret Street"],
      ["Oxford Circus Station / Regent Street", "Oxford Circus Station / Regent Street"],
      ["Oxford Circus Station  / Great Titchfiel", "Oxford Circus Station / Great Titchfiel"],
    ]) assert.equal(busStopDisplayName(raw), expected)
  })
})
