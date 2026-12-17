import { connection } from "next/server"
import { boardApiIds, boardApiResponse } from "@/lib/tfl/board-api"
import { getBoardDockEBikes } from "@/lib/tfl/board-live"

// Demo endpoint for this site's Board. Not a public API: self-host instead.
export async function GET(request: Request) {
  await connection()
  const ids = boardApiIds(new URL(request.url).searchParams.get("ids"))
  return boardApiResponse(await getBoardDockEBikes(ids), "slow")
}
