import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  BODS_FRESH_MS,
  BODS_KEEP_MS,
  createFeedMemo,
} from "@/lib/tfl/homepage-live/bods-cache"

const setup = () => {
  let clock = 1_000_000
  let calls = 0
  let next: () => Promise<number> = async () => ++calls
  const get = createFeedMemo(() => next(), () => clock)
  return {
    get,
    advance: (ms: number) => {
      clock += ms
    },
    fail: () => {
      next = async () => {
        throw new Error("BODS down")
      }
    },
    recover: (value: number) => {
      next = async () => value
    },
  }
}

describe("createFeedMemo", () => {
  it("shares one read inside the fresh window", async () => {
    const { get, advance } = setup()
    assert.equal(await get(), 1)
    advance(BODS_FRESH_MS - 1)
    assert.equal(await get(), 1)
  })

  it("reads again once the window has passed", async () => {
    const { get, advance } = setup()
    assert.equal(await get(), 1)
    advance(BODS_FRESH_MS)
    assert.equal(await get(), 2)
  })

  it("shares one refresh between callers that arrive together", async () => {
    const { get } = setup()
    const [a, b, c] = await Promise.all([get(), get(), get()])
    assert.deepEqual([a, b, c], [1, 1, 1])
  })

  it("serves the last read when a refresh fails, until it is too old", async () => {
    const { get, advance, fail } = setup()
    assert.equal(await get(), 1)
    fail()
    advance(BODS_FRESH_MS)
    assert.equal(await get(), 1)
    advance(BODS_KEEP_MS)
    await assert.rejects(get(), /BODS down/)
  })

  it("does not keep a failure, so the next caller tries again", async () => {
    const { get, fail, recover } = setup()
    fail()
    await assert.rejects(get(), /BODS down/)
    recover(7)
    assert.equal(await get(), 7)
  })
})
