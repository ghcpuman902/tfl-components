import { isObservatoryCronAuthorized } from "@/lib/tfl/observatory/cron-auth"
import {
  isLyftEbikeWatchEnabled,
  runLyftEbikeWatch,
  sendLyftEbikeWebhook,
} from "@/lib/tfl/observatory/lyft-ebike"

export const maxDuration = 60

export async function GET(request: Request) {
  if (!isObservatoryCronAuthorized(request)) {
    return new Response("Unauthorized", { status: 401 })
  }
  if (!isLyftEbikeWatchEnabled()) return Response.json({ ok: true, ran: false })

  const result = await runLyftEbikeWatch()
  const webhook = await sendLyftEbikeWebhook(result)
  return Response.json({
    ok: true,
    ran: true,
    state: result.state,
    problems: result.problems.length,
    requests: result.requests,
    webhook,
  })
}
