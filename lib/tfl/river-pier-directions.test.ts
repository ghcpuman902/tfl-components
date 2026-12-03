import assert from "node:assert/strict"
import { test } from "node:test"
import { riverPierDirection } from "@/lib/tfl/river-pier-directions"

test("directions follow each river route from the pier to its terminal", () => {
  const tower = riverPierDirection("930GTMP")
  assert.match(tower ?? "", /Barking Riverside/)
  assert.match(tower ?? "", /Battersea Power Station/)
  assert.match(tower ?? "", /Putney/)
  assert.equal(riverPierDirection("930GNEL"), "towards Canary Wharf")
  assert.equal(riverPierDirection("unknown"), undefined)
})
