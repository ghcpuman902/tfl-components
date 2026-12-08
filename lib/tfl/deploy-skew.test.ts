import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  DEPLOY_SKEW_RELOAD_WINDOW_MS,
  DeploySkewError,
  canSpendDeploySkewReload,
  expectRows,
  isDeploySkewError,
  parseDeploySkewReloadLog,
  spendDeploySkewReload,
} from "./deploy-skew"

describe("deploy skew", () => {
  it("knows the errors an older deploy causes", () => {
    const named = (name: string) => Object.assign(new Error("x"), { name })
    assert.equal(isDeploySkewError(named("UnrecognizedActionError")), true)
    assert.equal(isDeploySkewError(named("ChunkLoadError")), true)
    assert.equal(
      isDeploySkewError(new Error("Failed to load chunk /_next/static/chunks/a.js")),
      true
    )
    assert.equal(isDeploySkewError(new DeploySkewError()), true)
    assert.equal(isDeploySkewError(new TypeError("fetch failed")), false)
    assert.equal(isDeploySkewError("ChunkLoadError"), false)
  })

  it("treats a result that is not a list as skew", () => {
    assert.deepEqual(expectRows([1]), [1])
    assert.throws(
      () => expectRows({ rows: [] } as unknown as number[]),
      DeploySkewError
    )
  })

  it("spends at most two reloads per window, then opens a new window", () => {
    let log = parseDeploySkewReloadLog(null)
    const start = 1_000
    assert.equal(canSpendDeploySkewReload(log, start), true)
    log = spendDeploySkewReload(log, start)
    log = spendDeploySkewReload(log, start + 5_000, "dpl_b")
    assert.deepEqual(log, { n: 2, first: start, forId: "dpl_b" })
    assert.equal(canSpendDeploySkewReload(log, start + 6_000), false)
    const later = start + DEPLOY_SKEW_RELOAD_WINDOW_MS
    assert.equal(canSpendDeploySkewReload(log, later), true)
    assert.deepEqual(spendDeploySkewReload(log, later), { n: 1, first: later })
    assert.deepEqual(parseDeploySkewReloadLog(JSON.stringify(log)), log)
    assert.equal(parseDeploySkewReloadLog("{"), null)
  })
})
