import { strict as assert } from "node:assert"
import { test } from "node:test"
import { hideLine, removeGroup, reorderGroup, reorderLine, unhideLine } from "./nested-groups"

test("groups and their lines can be ordered, hidden, restored and removed", () => {
  const initial = [{ name: "A", lines: ["1", "2"], hidden: [] }, { name: "B", lines: ["3"], hidden: [] }]
  const ordered = reorderGroup(initial, "B", 0)
  assert.deepEqual(ordered.map((group) => group.name), ["B", "A"])
  const lines = reorderLine(ordered, "A", "1", 1)
  assert.deepEqual(lines[1]?.lines, ["2", "1"])
  const hidden = hideLine(lines, "A", "2")
  assert.deepEqual(hidden[1]?.hidden, ["2"])
  assert.deepEqual(unhideLine(hidden, "A", "2")[1]?.lines, ["1", "2"])
  assert.deepEqual(removeGroup(hidden, "A").map((group) => group.name), ["B"])
  assert.deepEqual(initial[0]?.lines, ["1", "2"])
})
