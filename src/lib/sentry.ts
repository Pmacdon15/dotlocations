/*
 * Sentry error reporting. .github/workflows/sentry-poll.yml opens a GitHub
 * issue for each new error and starts the Claude Code
 * workflow (.github/workflows/claude.yml).
 *
 * Errors only: no tracing, replays or logs, and no personal data. Reporting
 * is off unless NEXT_PUBLIC_SENTRY_DSN is set, so local dev and CI send
 * nothing. Imported by the instrumentation files, so relative imports only.
 */

/**
 * Sentry's managed tunnel: the browser posts events to this same-origin path
 * and the server forwards them, so the CSP's `connect-src 'self'` covers it
 * and ad blockers don't drop them. Set the same value on both sides.
 */
export const SENTRY_TUNNEL = { path: "/monitoring" };

/** Script URLs of Google Maps' own JavaScript (app:///maps-api-v3/... once Sentry rewrites them). */
const GOOGLE_MAPS_FRAME = /(^|\/)maps-api-v3\/|maps\.googleapis\.com\/|maps\.gstatic\.com\//;
/** Sentry's own wrapper frames (the requestAnimationFrame/setTimeout instrumentation). */
const SENTRY_FRAME = /@sentry\//;

type StackFrame = { filename?: string; abs_path?: string; module?: string };
type ErrorEventLike = {
  exception?: { values?: { stacktrace?: { frames?: StackFrame[] }; mechanism?: { handled?: boolean } }[] };
};

/**
 * An unhandled error thrown entirely inside Google Maps' own code, e.g.
 * "Cannot read properties of undefined (reading 'getRootNode')" from a render
 * frame Google scheduled before the map was torn down (Sentry DOTLOCATIONS-1,
 * DOTLOCATIONS-A). None of our code is on the stack, so there is nothing to
 * fix here and the map carries on; reporting them only opened GitHub issues
 * for the poll to triage. Errors with any of our frames still go through.
 */
export function isGoogleMapsInternalError(event: ErrorEventLike): boolean {
  const values = event.exception?.values;
  if (!values?.length) return false;
  return values.every((value) => {
    if (value.mechanism?.handled) return false;
    const frames = (value.stacktrace?.frames ?? []).filter(
      (frame) => !SENTRY_FRAME.test(`${frame.filename ?? ""} ${frame.abs_path ?? ""} ${frame.module ?? ""}`),
    );
    return frames.length > 0 && frames.every((frame) => GOOGLE_MAPS_FRAME.test(frame.filename ?? frame.abs_path ?? ""));
  });
}

/** Drops events Sentry shouldn't report (see isGoogleMapsInternalError). */
export function beforeSend<E extends ErrorEventLike>(event: E): E | null {
  return isGoogleMapsInternalError(event) ? null : event;
}

export function sentryOptions({ dsn, environment }: { dsn: string | undefined; environment: string | undefined }) {
  return {
    dsn,
    enabled: Boolean(dsn),
    environment: environment || "development",
    tracesSampleRate: 0,
    sendDefaultPii: false,
    beforeSend,
  };
}
