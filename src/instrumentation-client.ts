import { SENTRY_TUNNEL, sentryOptions } from "./lib/sentry";

type SentryModule = typeof import("@sentry/nextjs");

/*
 * Sentry loads after the page has loaded, not before it hydrates: the SDK was
 * one of the biggest scripts on the critical path, and on phones it pushed
 * back the map (the page's largest paint). Uncaught errors and rejections that
 * happen before it's ready are queued here and sent once it starts, so
 * hydration errors still reach Sentry and the GitHub issue workflow.
 */

let sentry: SentryModule | undefined;
const pending: unknown[] = [];

function queueError(event: ErrorEvent) {
  pending.push(event.error ?? new Error(event.message));
}

function queueRejection(event: PromiseRejectionEvent) {
  pending.push(event.reason);
}

/** Loads and starts Sentry, then sends anything queued before it was ready. */
export async function startSentry(): Promise<void> {
  if (sentry) return;
  const loaded = await import("@sentry/nextjs");
  // Written out in full so Next inlines the NEXT_PUBLIC_ values into the client bundle.
  loaded.init({
    ...sentryOptions({
      dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
      environment: process.env.NEXT_PUBLIC_VERCEL_ENV,
    }),
    tunnel: SENTRY_TUNNEL,
  });
  sentry = loaded;
  if (typeof window !== "undefined") {
    window.removeEventListener("error", queueError);
    window.removeEventListener("unhandledrejection", queueRejection);
  }
  for (const error of pending.splice(0)) loaded.captureException(error);
}

if (typeof window !== "undefined" && process.env.NEXT_PUBLIC_SENTRY_DSN) {
  window.addEventListener("error", queueError);
  window.addEventListener("unhandledrejection", queueRejection);

  const whenIdle = () => {
    const idle = window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1));
    idle(() => void startSentry());
  };
  if (document.readyState === "complete") whenIdle();
  else window.addEventListener("load", whenIdle, { once: true });
}

/** Lets Sentry see client-side navigations once it has started. */
export function onRouterTransitionStart(...args: Parameters<SentryModule["captureRouterTransitionStart"]>) {
  sentry?.captureRouterTransitionStart(...args);
}
