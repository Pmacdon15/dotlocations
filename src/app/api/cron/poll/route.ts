import { start } from "workflow/api";
import { albertaHour, isPollHour } from "@/lib/ingest/sources";
import { pollSources } from "@/workflows/poll-sources";

/**
 * Called by Vercel Cron at the top of every hour (see vercel.json), with
 * `Authorization: Bearer $CRON_SECRET`. Starts a poll on the Alberta-time
 * schedule (hourly 4 am–8 pm, then every 2 hours overnight) and skips other
 * times. Alberta's UTC offset is a whole number of hours, so a UTC hour is
 * always a whole Alberta hour, in summer and winter time alike.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const now = new Date();
  const hour = albertaHour(now);
  if (!isPollHour(hour)) {
    return Response.json({ skipped: `no poll scheduled at ${hour}:00 Alberta time`, hour });
  }
  const missing = ["SCRAPECREATORS_API_KEY", "ANTHROPIC_API_KEY"].filter((k) => !process.env[k]);
  if (missing.length) {
    return Response.json({ skipped: `${missing.join(" and ")} not set` });
  }
  const run = await start(pollSources, [hour]);
  return Response.json({ started: run.runId, hour });
}
