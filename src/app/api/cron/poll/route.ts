import { start } from "workflow/api";
import { albertaHour, isPollHour } from "@/lib/ingest/sources";
import { pollSources } from "@/workflows/poll-sources";

/**
 * Called by Vercel Cron every half hour (see vercel.json), with
 * `Authorization: Bearer $CRON_SECRET`. Starts a poll on the Alberta-time
 * schedule (half-hourly 6 am–6 pm, then 10 pm and 2 am) and skips other times.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const now = new Date();
  const hour = albertaHour(now);
  // Alberta's UTC offset is a whole number of hours, so the minutes match.
  const halfPast = now.getUTCMinutes() >= 30;
  if (!isPollHour(hour, halfPast)) {
    return Response.json({ skipped: `no poll scheduled at ${hour}:${halfPast ? "30" : "00"} Alberta time`, hour });
  }
  const missing = ["SCRAPECREATORS_API_KEY", "ANTHROPIC_API_KEY"].filter((k) => !process.env[k]);
  if (missing.length) {
    return Response.json({ skipped: `${missing.join(" and ")} not set` });
  }
  const run = await start(pollSources, [hour, halfPast]);
  return Response.json({ started: run.runId, hour });
}
