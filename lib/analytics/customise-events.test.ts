import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { ANALYTICS_EVENT_NAMES } from "./events"
import {
  CUSTOMISE_EVENT_NAMES,
  createCustomiseEventLogger,
  type CustomiseEvent,
} from "./customise-events"

describe("customise events", () => {
  it("are known analytics events", () => {
    for (const name of CUSTOMISE_EVENT_NAMES) {
      assert.ok((ANALYTICS_EVENT_NAMES as readonly string[]).includes(name))
    }
  })

  it("stays local now the C/D/R split is gone", () => {
    const local: CustomiseEvent[] = []
    const log = createCustomiseEventLogger({
      local: (event) => local.push(event),
    })
    log("customise_done")
    assert.equal(local.length, 1)
    assert.equal(local[0]?.variant, "r")
  })
})
