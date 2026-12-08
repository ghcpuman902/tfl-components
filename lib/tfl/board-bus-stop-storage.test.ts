import assert from "node:assert/strict"
import { it } from "node:test"
import { BOARD_BUS_STOP_STORAGE_KEY, busSkeletonGroupCount, readStoredBusStop, writeLiveBusGroupCount, writeStoredBusStop } from "./board-bus-stop-storage"

it("uses live counts for RF, RC and RG and the default for an unseen stop", () => {
  const data = new Map<string, string>()
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
  } } })
  try {
    for (const [id, count] of [["490000173RF", 5], ["490000173RC", 4], ["490000173RG", 6]] as const) {
      writeStoredBusStop(id, { name: "Oxford Circus", letter: id.slice(-2) })
      writeLiveBusGroupCount(id, count, true)
      assert.equal(busSkeletonGroupCount(readStoredBusStop(id)), count)
    }
    assert.equal(busSkeletonGroupCount(readStoredBusStop("unseen")) ?? 4, 4)
    data.set(BOARD_BUS_STOP_STORAGE_KEY, JSON.stringify({ old: { name: "Oxford Circus", groupCount: 12 } }))
    assert.equal(busSkeletonGroupCount(readStoredBusStop("old")) ?? 4, 4)
    assert.equal(readStoredBusStop("old")?.name, "Oxford Circus")
  } finally { Reflect.deleteProperty(globalThis, "window") }
})

it("writes only non-empty loaded counts and tolerates bad or unavailable storage", () => {
  const data = new Map<string, string>()
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
  } } })
  try {
    writeStoredBusStop("RF", { name: "Oxford Circus", letter: "RF" })
    writeLiveBusGroupCount("RF", 5, true)
    writeLiveBusGroupCount("RF", 0, true)
    writeLiveBusGroupCount("RF", 3, false)
    assert.equal(readStoredBusStop("RF")?.groupCount, 5)
    writeStoredBusStop("RF", { name: "Oxford Circus", letter: "RF" })
    assert.equal(readStoredBusStop("RF")?.groupCount, 5)
    writeLiveBusGroupCount("RF", 100, true)
    assert.equal(readStoredBusStop("RF")?.groupCount, 32)
    data.set(BOARD_BUS_STOP_STORAGE_KEY, "{")
    assert.equal(readStoredBusStop("RF"), undefined)
    Object.defineProperty(globalThis, "window", { configurable: true, value: { get localStorage() { throw new Error("unavailable") } } })
    assert.equal(readStoredBusStop("RF"), undefined)
    assert.doesNotThrow(() => writeLiveBusGroupCount("RF", 5, true))
    assert.doesNotThrow(() => writeStoredBusStop("RF", { name: "Oxford Circus" }))
  } finally { Reflect.deleteProperty(globalThis, "window") }
})
