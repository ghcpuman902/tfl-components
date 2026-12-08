import { connection } from "next/server"
import { boardApiIds, boardApiResponse } from "@/lib/tfl/board-api"
import { getLineArrivalsAction } from "@/lib/tfl/live-arrivals-action"

/** Shared-track tagging for the Board: curated line sets only. */
export async function GET(request: Request) {
  await connection()
  const lines = boardApiIds(new URL(request.url).searchParams.get("lines"))
  return boardApiResponse(await getLineArrivalsAction(lines), "arrivals")
}
