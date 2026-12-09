import { start } from "workflow/api";
import { pollSourcesForADay } from "@/workflows/poll-sources";

/** The daily cron fires at 12:00 UTC (see vercel.json). */
const CRON_HOUR_UTC = 12;

/**
 * Starts a polling run. Called by Vercel Cron daily and by the "Poll after
 * deploy" GitHub Action. Both send `Authorization: Bearer $CRON_SECRET`.
 *
 * `?polls=N` (1–24) sets how many hourly polls the run does;
 * `?polls=until-cron` polls hourly until the next daily cron takes over.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const missing = ["SCRAPECREATORS_API_KEY", "ANTHROPIC_API_KEY"].filter((k) => !process.env[k]);
  if (missing.length) {
    return Response.json({ skipped: `${missing.join(" and ")} not set` });
  }
  const polls = pollCount(new URL(request.url).searchParams.get("polls"), new Date());
  const run = await start(pollSourcesForADay, [polls]);
  return Response.json({ started: run.runId, polls });
}

function pollCount(param: string | null, now: Date): number {
  if (param === "until-cron") {
    const hours = (CRON_HOUR_UTC - now.getUTCHours() + 24) % 24;
    return Math.max(1, hours);
  }
  const n = Number(param);
  return Number.isInteger(n) && n >= 1 && n <= 24 ? n : 24;
}
