import assert from "node:assert/strict"
import { it } from "node:test"
import { runCheck } from "./check"

// Run by checks.test.ts in a child node --test process, so the runner's own
// failure output can be inspected. Not matched by the unit test globs.
it("fails with the fix", () => {
  runCheck(
    {
      name: "height limit",
      fix: "keep the height limit at 40.",
      run: () => {
        assert.equal(41, 40)
      },
    },
    {}
  )
})

it("fails a deep comparison with the fix", () => {
  runCheck(
    {
      name: "shape",
      fix: "return the rows in board order.",
      run: () => {
        assert.deepEqual({ rows: [1] }, { rows: [2] })
      },
    },
    {}
  )
})
