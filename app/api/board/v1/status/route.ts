import { connection } from "next/server"
import { boardApiResponse } from "@/lib/tfl/board-api"
import { getCachedLineStatuses } from "@/lib/tfl/status-data"

export async function GET() {
  await connection()
  try {
    const { data, fetchedAt, rateLimited = false } = await getCachedLineStatuses()
    return boardApiResponse({ ok: true, data, fetchedAt, rateLimited }, "slow")
  } catch {
    return boardApiResponse(
      { ok: false, error: "Line status is unavailable right now." },
      "slow"
    )
  }
}
