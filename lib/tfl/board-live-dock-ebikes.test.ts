import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { getBoardDockEBikes } from "@/lib/tfl/board-live"

describe("getBoardDockEBikes", () => {
  it("rejects ids with a leading zero or that are not docks, without any request", async () => {
    const result = await getBoardDockEBikes([
      "06",
      "BikePoints_0046",
      "abc",
      "",
    ])
    assert.deepEqual(result, {
      ok: false,
      kind: "rejected",
      error: "Choose cycle docks to show nearby bikes.",
    })
  })
})
