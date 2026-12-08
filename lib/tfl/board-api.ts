/**
 * Board live data over plain GETs. A route outlives the deploy that served the
 * page, so an open board keeps its data across a deploy. Bodies change
 * additively only; `board-api.test.ts` pins their keys.
 */

export const BOARD_API_V1 = "/api/board/v1"

export type BoardLiveFailureKind = "rate-limited" | "rejected" | "failed"

export type BoardLiveResult<T> =
  | { ok: true; data: T }
  | { ok: false; kind: BoardLiveFailureKind; error: string }

/** Seconds a CDN may serve a body, then serve it stale while it refetches. */
export const BOARD_API_CACHE = {
  arrivals: { maxAge: 10, stale: 10 },
  slow: { maxAge: 30, stale: 30 },
} as const

export type BoardApiCache = keyof typeof BOARD_API_CACHE

/** Only answers carry CDN caching; failures and quota hits are never cached. */
export const boardApiResponse = <
  T extends { ok: boolean; kind?: BoardLiveFailureKind; rateLimited?: boolean },
>(
  body: T,
  cache: BoardApiCache
): Response => {
  const { maxAge, stale } = BOARD_API_CACHE[cache]
  const status = body.ok
    ? 200
    : body.kind === "rejected"
      ? 400
      : body.kind === "rate-limited"
        ? 429
        : 502
  const cacheable = body.ok && !body.rateLimited
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": cacheable
        ? `public, max-age=0, s-maxage=${maxAge}, stale-while-revalidate=${stale}`
        : "no-store",
    },
  })
}

/** Ids from a comma list, deduped, empty entries dropped. */
export const boardApiIds = (value: string | null): string[] =>
  value
    ? [...new Set(value.split(",").map((id) => id.trim()).filter(Boolean))]
    : []
