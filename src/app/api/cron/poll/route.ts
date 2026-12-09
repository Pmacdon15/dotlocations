import { start } from "workflow/api";
import { pollSourcesForADay } from "@/workflows/poll-sources";

/** Vercel Cron calls this daily (see vercel.json) with the CRON_SECRET. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!process.env.SCRAPECREATORS_API_KEY) {
    return Response.json({ skipped: "SCRAPECREATORS_API_KEY is not set yet" });
  }
  const run = await start(pollSourcesForADay, [24]);
  return Response.json({ started: run.runId });
}
