import assert from "node:assert/strict"
import type * as BoardPanelHold from "@/lib/tfl/board-panel-hold"
import type { Check } from "./check"

type Impl = typeof BoardPanelHold

const remembered = (impl: Impl, count: number): Readonly<Record<string, number>> => {
  let heights: Readonly<Record<string, number>> = {}
  for (let index = 0; index < count; index += 1) {
    heights = impl.rememberBoardPanelHeight(heights, `k${index}`, 100 + index)
  }
  return heights
}

export const boardPanelHoldChecks: readonly Check<Impl>[] = [
  {
    name: "keeps the forty newest remembered heights",
    fix:
      "keep BOARD_PANEL_HEIGHTS_LIMIT at 40 and drop the oldest entry first when remembering a height (lib/tfl/board-panel-hold.ts).",
    run: (impl) => {
      const keys = Object.keys(remembered(impl, 45))
      assert.equal(keys.length, 40)
      assert.equal(keys[0], "k5")
      assert.equal(keys.at(-1), "k44")
    },
  },
  {
    name: "rounds the width to the nearest 10px, up as well as down",
    fix:
      "round the width with Math.round to the nearest 10px in boardPanelHoldKey, so 354 gives 350 and 356 gives 360.",
    run: (impl) => {
      assert.equal(impl.boardPanelHoldKey("rail", "940GZZLUTWH", 354), "rail:940GZZLUTWH:350")
      assert.equal(impl.boardPanelHoldKey("river", "x", 356), "river:x:360")
    },
  },
  {
    name: "reads only positive finite heights from storage, rounded",
    fix:
      "have parseBoardPanelHeights keep only finite numbers that Math.round turns into a positive integer, and return an empty object for anything that is not a plain object.",
    run: (impl) => {
      assert.deepEqual(impl.parseBoardPanelHeights("x"), {})
      assert.deepEqual(
        impl.parseBoardPanelHeights({
          a: 120.4,
          b: -1,
          c: "9",
          d: Number.NaN,
          e: 0,
          f: 7.6,
          g: Number.POSITIVE_INFINITY,
        }),
        { a: 120, f: 8 }
      )
    },
  },
  {
    name: "ignores a height that is unusable or rounds to the one it holds",
    fix:
      "have rememberBoardPanelHeight return the same object when the height is not positive, not finite, or rounds to the value already stored.",
    run: (impl) => {
      const one = impl.rememberBoardPanelHeight({}, "k", 400.2)
      assert.deepEqual(one, { k: 400 })
      assert.equal(impl.rememberBoardPanelHeight(one, "k", 400.3), one)
      assert.equal(impl.rememberBoardPanelHeight(one, "k", -5), one)
      assert.equal(impl.rememberBoardPanelHeight(one, "k", Number.NaN), one)
    },
  },
  {
    name: "moves an updated key to the newest position",
    fix:
      "remove the key before appending it in rememberBoardPanelHeight, so an updated height becomes the newest entry.",
    run: (impl) => {
      const two = impl.rememberBoardPanelHeight({ a: 100, b: 200 }, "a", 150)
      assert.deepEqual(Object.keys(two), ["b", "a"])
      assert.equal(two["a"], 150)
    },
  },
  {
    name: "only a pending bus or river without a held height holds up the panels below",
    fix:
      "in planBoardPanelHold, let only a pending bus or river with no held height set waiting on the panels after it; rail, cycle and status never block.",
    run: (impl) => {
      const waiting = (
        panels: Parameters<Impl["planBoardPanelHold"]>[0]
      ): boolean[] => impl.planBoardPanelHold(panels).map((panel) => panel.waiting)
      assert.deepEqual(
        waiting([
          { kind: "rail", pending: false, held: 10 },
          { kind: "river", pending: true, held: undefined },
          { kind: "cycle", pending: true, held: undefined },
        ]),
        [false, false, true]
      )
      assert.deepEqual(
        waiting([
          { kind: "rail", pending: true, held: undefined },
          { kind: "cycle", pending: true, held: undefined },
          { kind: "status", pending: true, held: undefined },
          { kind: "bus", pending: true, held: undefined },
        ]),
        [false, false, false, false]
      )
    },
  },
]
