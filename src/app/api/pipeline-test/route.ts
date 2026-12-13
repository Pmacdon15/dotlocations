import * as Sentry from "@sentry/nextjs";

/** In the message, so the test is easy to spot in Sentry and GitHub. */
export const PIPELINE_TEST_MESSAGE = "Pipeline test";

/**
 * Sends a fake error to Sentry, to check the Sentry → GitHub → Claude
 * auto-fix pipeline end to end (docs/auto-fix-pipeline.md). Needs
 * `Authorization: Bearer $CRON_SECRET`, like the cron route. Each call sends one
 * error with the time in it and its own fingerprint, so Sentry opens a new
 * issue instead of grouping it with the last test.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const sentAt = new Date().toISOString();
  const eventId = Sentry.captureException(new Error(`${PIPELINE_TEST_MESSAGE}: sent at ${sentAt}`), {
    fingerprint: ["pipeline-test", sentAt],
    tags: { pipeline_test: "true" },
  });
  // A serverless function can stop as soon as it answers: send the event first.
  await Sentry.flush(2000);
  return Response.json({ sent: sentAt, eventId });
}
