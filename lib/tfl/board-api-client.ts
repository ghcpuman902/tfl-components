import { BOARD_API_V1 } from "@/lib/tfl/board-api"
import { DeploySkewError } from "@/lib/tfl/deploy-skew"

const TIMEOUT_MS = 15_000

/**
 * GET a Board route and return its JSON body. A missing route (404 without a
 * body) means a newer deploy removed it; other non-JSON answers are outages.
 */
export const getBoardApi = async <T extends { ok: boolean }>(
  path: "arrivals" | "line-arrivals" | "status" | "docks" | "dock-ebikes",
  params: Record<string, string> = {}
): Promise<T> => {
  const query = new URLSearchParams(params).toString()
  const response = await fetch(
    `${BOARD_API_V1}/${path}${query ? `?${query}` : ""}`,
    { signal: AbortSignal.timeout(TIMEOUT_MS) }
  )
  const body: unknown = await response.json().catch(() => null)
  if (typeof body === "object" && body !== null && "ok" in body) return body as T
  if (response.status === 404) throw new DeploySkewError()
  throw new Error("Live data is unavailable right now.")
}
