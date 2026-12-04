import assert from "node:assert/strict"
import { it } from "node:test"
import { BOARD_BUS_STOP_STORAGE_KEY, busSkeletonGroupCount, readStoredBusStop, writeStoredBusStop } from "./board-bus-stop-storage"

it("chooses known route counts for RF, RC and RG before stored counts", () => {
  const stored = { name: "Oxford Circus", groupCount: 2 }
  for (const [id, count] of [["490000173RF", 5], ["490000173RC", 5], ["490000173RG", 6]] as const) {
    assert.equal(busSkeletonGroupCount(count, stored), count, id)
  }
  assert.equal(busSkeletonGroupCount(undefined, stored), 2)
  assert.equal(busSkeletonGroupCount(undefined, undefined), 2, "unseen stop")
})

it("reads and writes stop records and tolerates bad or unavailable storage", () => {
  const data = new Map<string, string>()
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
  }
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: storage } })
  try {
    writeStoredBusStop("stored-only", { name: "Oxford Circus", letter: "RF", groupCount: 5 })
    assert.deepEqual(readStoredBusStop("stored-only"), { name: "Oxford Circus", letter: "RF", groupCount: 5 })
    assert.equal(busSkeletonGroupCount(undefined, readStoredBusStop("stored-only")), 5)
    data.set(BOARD_BUS_STOP_STORAGE_KEY, "{")
    assert.equal(readStoredBusStop("stored-only"), undefined)
    Object.defineProperty(globalThis, "window", { configurable: true, value: { get localStorage() { throw new Error("unavailable") } } })
    assert.equal(readStoredBusStop("stored-only"), undefined)
    assert.doesNotThrow(() => writeStoredBusStop("stored-only", { name: "Oxford Circus", groupCount: 5 }))
  } finally {
    Reflect.deleteProperty(globalThis, "window")
  }
})
