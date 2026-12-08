import { connection } from "next/server"
import { boardApiIds, boardApiResponse } from "@/lib/tfl/board-api"
import { getBoardBikePoints } from "@/lib/tfl/board-live"

export async function GET(request: Request) {
  await connection()
  const ids = boardApiIds(new URL(request.url).searchParams.get("ids"))
  return boardApiResponse(await getBoardBikePoints(ids), "slow")
}
