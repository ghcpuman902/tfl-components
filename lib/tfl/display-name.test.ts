import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { formatStationLabel } from "@/lib/tfl/station-typography"
import {
  busStopDisplayName,
  shortStationName,
  tidyDisplayName,
  tidyTowards,
  towardsText,
  withTidyNames,
  withTidyTowards,
} from "@/lib/tfl/display-name"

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
    ] as const) assert.equal(busStopDisplayName(raw), expected)
  })
})

describe("tidyTowards", () => {
  it("lowercases the standalone joining Or TfL capitalises", () => {
    assert.equal(
      tidyTowards("Baker Street Or Great Portand Street"),
      "Baker Street or Great Portand Street"
    )
    assert.equal(tidyTowards("Archway Or Highgate Or Muswell Hill"), "Archway or Highgate or Muswell Hill")
    assert.equal(tidyTowards("Euston  Or  Camden Town"), "Euston or Camden Town")
  })
  it("leaves names that start with Or, and text with no joining word", () => {
    for (const text of ["Orpington", "Oran Road", "Or Street", "Bromley Or", "Moorgate", "Marble Arch"])
      assert.equal(tidyTowards(text), text)
    assert.equal(tidyTowards("Orchard Place Or Oran Road"), "Orchard Place or Oran Road")
    assert.equal(tidyTowards("Victoria Or Pimlico Orbital"), "Victoria or Pimlico Orbital")
  })
  it("words the direction line, or nothing when TfL has none", () => {
    assert.equal(towardsText("Baker Street Or Great Portand Street"), "towards Baker Street or Great Portand Street")
    assert.equal(towardsText("Oxford Circus"), "towards Oxford Circus")
    assert.equal(towardsText(undefined), undefined)
    assert.equal(towardsText(""), undefined)
    assert.equal(towardsText("   "), undefined)
  })
  it("tidies each arrival row's towards and keeps untouched rows as they are", () => {
    const joined = { lineId: "18", towards: "Baker Street Or Great Portand Street" }
    const plain = { lineId: "205", towards: "Euston" }
    const none: { lineId: string; towards?: string } = { lineId: "27" }
    const [a, b, c] = withTidyTowards([joined, plain, none])
    assert.equal(a?.towards, "Baker Street or Great Portand Street")
    assert.equal(a?.lineId, "18")
    assert.equal(b, plain)
    assert.equal(c, none)
  })
})

describe("stop name fitting", () => {
  const measure = (text: string) => text.length
  const fit = (name: string, maxWidth: number) => formatStationLabel(
    busStopDisplayName(name), measure,
    { maxWidth, fontSize: 1, maxLines: 1, allowAbbreviation: true, allowScaleDown: false }
  ).lines.join(" ")

  it("keeps the full name when it fits and abbreviates only when needed", () => {
    const name = "Oxford Circus Stn / Margaret Street"
    assert.equal(fit(name, 100), "Oxford Circus Station / Margaret Street")
    assert.equal(fit(name, 30), "Oxford Circus Stn / Margaret St")
  })

  it("preserves the distinct slash parts when abbreviated", () => {
    const regent = fit("Oxford Circus Station / Regent Street", 30)
    const titchfield = fit("Oxford Circus Station / Great Titchfiel", 30)
    assert.match(regent, /\//)
    assert.match(titchfield, /\//)
    assert.notEqual(regent, titchfield)
    assert.notEqual(regent, "Oxford Circus")
    assert.notEqual(titchfield, "Oxford Circus")
  })

  it("fits the full name on two lines before abbreviating", () => {
    const result = formatStationLabel("Oxford Circus Station / Regent Street", measure, {
      maxWidth: 23, fontSize: 1, maxLines: 2, allowAbbreviation: true, allowScaleDown: false,
    })
    assert.equal(result.lines.join(" "), "Oxford Circus Station / Regent Street")
    assert.equal(result.fits, true)
  })

  it("never mixes full and abbreviated occurrences of the same word", () => {
    const name = "Station Street / Station Street"
    for (let width = 8; width <= name.length; width++) {
      const result = formatStationLabel(name, measure, {
        maxWidth: width, fontSize: 1, maxLines: 2, allowAbbreviation: true, allowScaleDown: false,
      }).lines.join(" ")
      assert.ok(!(/\bStation\b/.test(result) && /\bStn\b/.test(result)))
      assert.ok(!(/\bStreet\b/.test(result) && /\bSt\b/.test(result)))
    }
  })
})
