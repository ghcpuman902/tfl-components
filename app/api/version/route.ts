import { connection } from "next/server"

/** The deploy that answers now. A plain fetch is never pinned, so an old tab sees a newer id. */
export async function GET() {
  await connection()
  const id =
    process.env.NEXT_DEPLOYMENT_ID || process.env.VERCEL_DEPLOYMENT_ID || null
  return Response.json({ id }, { headers: { "Cache-Control": "no-store" } })
}
