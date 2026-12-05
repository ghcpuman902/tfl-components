import assert from "node:assert/strict"
import { it } from "node:test"
import { BOARD_RIVER_PIER_STORAGE_KEY, readStoredRiverPierName, writeStoredRiverPierNames } from "./board-river-pier-storage"

it("keeps the last catalogue name of each pier and tolerates bad or unavailable storage", () => {
  const data = new Map<string, string>()
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
  } } })
  try {
    assert.equal(readStoredRiverPierName("930GWMR"), undefined)
    writeStoredRiverPierNames([{ id: "930GWMR", name: "Westminster Pier" }])
    writeStoredRiverPierNames([{ id: "930GCAW", name: "Canary Wharf Pier" }, { id: "930GX", name: "" }])
    assert.equal(readStoredRiverPierName("930GWMR"), "Westminster Pier")
    assert.equal(readStoredRiverPierName("930GCAW"), "Canary Wharf Pier")
    assert.equal(readStoredRiverPierName("930GX"), undefined)
    data.set(BOARD_RIVER_PIER_STORAGE_KEY, "{")
    assert.equal(readStoredRiverPierName("930GWMR"), undefined)
    Object.defineProperty(globalThis, "window", { configurable: true, value: { get localStorage() { throw new Error("unavailable") } } })
    assert.equal(readStoredRiverPierName("930GWMR"), undefined)
    assert.doesNotThrow(() => writeStoredRiverPierNames([{ id: "930GWMR", name: "Westminster Pier" }]))
  } finally { Reflect.deleteProperty(globalThis, "window") }
})
