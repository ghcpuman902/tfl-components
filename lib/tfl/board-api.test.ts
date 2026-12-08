import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { boardApiIds, boardApiResponse } from "./board-api"

describe("board api", () => {
  it("lets a CDN cache answers only", () => {
    const cases = [
      [{ ok: true, data: [] }, 200, "public, max-age=0, s-maxage=10, stale-while-revalidate=10"],
      [{ ok: true, data: [], rateLimited: true }, 200, "no-store"],
      [{ ok: false, kind: "rejected", error: "x" }, 400, "no-store"],
      [{ ok: false, kind: "rate-limited", error: "x" }, 429, "no-store"],
      [{ ok: false, kind: "failed", error: "x" }, 502, "no-store"],
      [{ ok: false, error: "x" }, 502, "no-store"],
    ] as const
    for (const [body, status, cache] of cases) {
      const response = boardApiResponse(body, "arrivals")
      assert.equal(response.status, status)
      assert.equal(response.headers.get("cache-control"), cache)
    }
  })

  it("reads a comma list of ids", () => {
    assert.deepEqual(boardApiIds(" a,b,,a "), ["a", "b"])
    assert.deepEqual(boardApiIds(null), [])
  })
})
