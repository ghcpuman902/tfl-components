import { connection } from "next/server"
import { boardApiResponse } from "@/lib/tfl/board-api"
import { getBoardStopArrivals } from "@/lib/tfl/board-live"

export async function GET(request: Request) {
  await connection()
  const stop = new URL(request.url).searchParams.get("stop") ?? ""
  return boardApiResponse(await getBoardStopArrivals(stop), "arrivals")
}
