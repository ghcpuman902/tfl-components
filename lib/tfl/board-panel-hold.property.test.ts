import assert from "node:assert/strict"
import { it } from "node:test"
import fc from "fast-check"
import {
  BOARD_PANEL_HEIGHTS_LIMIT,
  boardPanelHoldKey,
  parseBoardPanelHeights,
  rememberBoardPanelHeight,
} from "@/lib/tfl/board-panel-hold"

const options = { numRuns: 200 }
const height = fc.integer({ min: 1, max: 10000 })
const writes = fc.tuple(
  fc.array(height, { minLength: 45, maxLength: 45 }),
  fc.array(fc.tuple(fc.integer({ min: 0, max: 59 }), height), { minLength: 20, maxLength: 60 })
).map(([initial, later]) => [
  ...initial.map((value, key): [number, number] => [key, value]),
  ...later,
])

// A sequence of writes never exceeds the storage limit.
it("limits the number of remembered heights", () => {
  assert.equal(BOARD_PANEL_HEIGHTS_LIMIT, 40)
  fc.assert(fc.property(writes, (entries) => {
    let heights = {}
    for (const [key, value] of entries) {
      heights = rememberBoardPanelHeight(heights, `k${key}`, value)
      assert.ok(Object.keys(heights).length <= BOARD_PANEL_HEIGHTS_LIMIT)
    }
  }), options)
})

// Changed writes retain the most recent keys in order, evicting the oldest.
it("orders and evicts changed writes by recency", () => {
  fc.assert(fc.property(writes, (entries) => {
    let heights: Readonly<Record<string, number>> = {}
    const expected = new Map<string, number>()
    for (const [number, value] of entries) {
      const key = `k${number}`
      heights = rememberBoardPanelHeight(heights, key, value)
      if (expected.get(key) !== value) {
        expected.delete(key)
        expected.set(key, value)
        if (expected.size > BOARD_PANEL_HEIGHTS_LIMIT) {
          const oldest = expected.keys().next().value
          if (oldest !== undefined) expected.delete(oldest)
        }
      }
      assert.deepEqual(Object.entries(heights), [...expected])
    }
  }), options)
})

// Repeating an unchanged write returns the same object and value.
it("keeps the object for an unchanged height", () => {
  fc.assert(fc.property(height, (value) => {
    const once = rememberBoardPanelHeight({}, "key", value)
    const twice = rememberBoardPanelHeight(once, "key", value)
    assert.strictEqual(twice, once)
    assert.deepEqual(twice, once)
  }), options)
})

// Non-positive finite heights and NaN leave the object unchanged.
it("ignores non-positive finite heights and NaN", () => {
  fc.assert(fc.property(fc.oneof(fc.integer({ max: 0 }), fc.constant(Number.NaN), fc.constant(Number.NEGATIVE_INFINITY)), (value) => {
    const previous = { key: 100 }
    assert.strictEqual(rememberBoardPanelHeight(previous, "other", value), previous)
  }), options)
})

// The latest valid height replaces the old value after rounding.
it("stores the latest rounded height", () => {
  fc.assert(fc.property(height, fc.integer({ min: 5, max: 100000 }), (first, tenths) => {
    const value = tenths / 10
    const once = rememberBoardPanelHeight({}, "key", first)
    assert.equal(rememberBoardPanelHeight(once, "key", value).key, Math.round(value))
  }), options)
})

// Parsing values that round positive is idempotent and yields positive integers.
it("parses stable positive integer heights", () => {
  const value = fc.oneof(fc.integer({ min: -1000, max: 10000 }).map((n) => n / 2), fc.string(), fc.constant(null), fc.constant(Number.POSITIVE_INFINITY), fc.constant(Number.NaN))
  fc.assert(fc.property(fc.dictionary(fc.string(), value), (stored) => {
    const parsed = parseBoardPanelHeights(stored)
    assert.deepEqual(parseBoardPanelHeights(parsed), parsed)
    for (const n of Object.values(parsed)) assert.ok(Number.isInteger(n) && n > 0)
  }), options)
})

// Widths in the same nearest-ten bucket produce the same key.
it("uses the same key throughout a width bucket", () => {
  fc.assert(fc.property(fc.integer({ min: 1, max: 1000 }), fc.integer({ min: -5, max: 4 }), fc.integer({ min: -5, max: 4 }), (bucket, a, b) => {
    assert.equal(boardPanelHoldKey("bus", "source", bucket * 10 + a), boardPanelHoldKey("bus", "source", bucket * 10 + b))
  }), options)
})

// A non-finite height leaves the object unchanged.
it("ignores positive infinity", () => {
  fc.assert(fc.property(height, (value) => {
    const previous = { key: value }
    assert.strictEqual(rememberBoardPanelHeight(previous, "other", Number.POSITIVE_INFINITY), previous)
  }), options)
})

// A stored fraction that rounds to zero is dropped, not clamped up to 1.
it("drops positive fractions below 0.5", () => {
  fc.assert(fc.property(fc.integer({ min: 1, max: 4 }), (tenths) => {
    assert.deepEqual(parseBoardPanelHeights({ key: tenths / 10 }), {})
  }), options)
  assert.deepEqual(parseBoardPanelHeights({ key: 0.4999 }), {})
})

// 0.5 is the first stored height that rounds up to a positive integer.
it("rounds a stored 0.5 up to 1", () => {
  assert.deepEqual(parseBoardPanelHeights({ key: 0.5 }), { key: 1 })
})
