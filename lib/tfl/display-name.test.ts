import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { tidyDisplayName, withTidyNames } from "@/lib/tfl/display-name"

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
  it("tidies the Board's dock names for display and keeps ids and counts", () => {
    const clean = { id: "BikePoints_2", name: "Crosswall, Tower", bikes: 10 }
    const docks = [{ id: "BikePoints_1", name: "Tower Gardens , Tower", bikes: 11 }, clean]
    const shown = withTidyNames(docks)
    assert.deepEqual(shown[0], { id: "BikePoints_1", name: "Tower Gardens, Tower", bikes: 11 })
    assert.equal(shown[1], clean)
    assert.equal(docks[0]!.name, "Tower Gardens , Tower")
  })
})
