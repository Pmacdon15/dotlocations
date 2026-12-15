import { afterEach, describe, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  captureRequestError: vi.fn(),
  captureRouterTransitionStart: vi.fn(),
  serveTunnelIntegration: vi.fn((options: unknown) => ({ tunnel: options })),
}));
vi.mock("@sentry/nextjs", () => sentry);

import { onRequestError, register } from "@/instrumentation";
import { beforeSend, isGoogleMapsInternalError, SENTRY_TUNNEL, sentryOptions } from "@/lib/sentry";

describe("sentryOptions", () => {
  it("reports errors only, without personal data, when a DSN is set", () => {
    expect(
      sentryOptions({
        dsn: "https://key@o1.ingest.sentry.io/1",
        environment: "production",
      }),
    ).toEqual({
      dsn: "https://key@o1.ingest.sentry.io/1",
      enabled: true,
      environment: "production",
      tracesSampleRate: 0,
      sendDefaultPii: false,
      beforeSend,
    });
  });

  it("is off without a DSN and names the environment development", () => {
    expect(sentryOptions({ dsn: undefined, environment: undefined })).toEqual(
      expect.objectContaining({
        enabled: false,
        environment: "development",
      }),
    );
  });

  it("tunnels browser events through a same-origin route", () => {
    expect(SENTRY_TUNNEL).toEqual({ path: "/monitoring" });
  });
});

describe("instrumentation", () => {
  afterEach(() => vi.resetModules());

  it("starts Sentry on the Node.js server, serving the browser tunnel", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://key@o1.ingest.sentry.io/1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    register();
    expect(sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({
        enabled: true,
        environment: "preview",
        integrations: [{ tunnel: { path: "/monitoring" } }],
      }),
    );
    expect(onRequestError).toBe(sentry.captureRequestError);
  });

  it("starts Sentry on the edge runtime without the tunnel", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://key@o1.ingest.sentry.io/1");
    vi.stubEnv("NEXT_RUNTIME", "edge");
    register();
    expect(sentry.init.mock.calls[0]?.[0]).not.toHaveProperty("integrations");
  });

  it("starts Sentry in the browser on demand, sending events through the tunnel", async () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
    vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", "production");
    const client = await import("@/instrumentation-client");
    // Not started while the page loads; startSentry runs once it's idle.
    expect(sentry.init).not.toHaveBeenCalled();
    await client.startSentry();
    expect(sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({
        enabled: false,
        environment: "production",
        tunnel: { path: "/monitoring" },
      }),
    );
    client.onRouterTransitionStart("/faq", "push");
    expect(sentry.captureRouterTransitionStart).toHaveBeenCalledWith("/faq", "push");
  });
});

/** Frames as Sentry recorded them for DOTLOCATIONS-1 (getRootNode) and DOTLOCATIONS-A (setAttribute). */
const sentryWrapper = {
  filename: "node_modules/@sentry/browser/src/helpers.ts",
  module: "@sentry/browser/src/helpers",
};
const mapsFrames = (file: string) => [
  sentryWrapper,
  { filename: "app:///maps-api-v3/api/js/67/4d/common.js" },
  { filename: "app:///maps-api-v3/api/js/67/4d/common.js" },
  { filename: `app:///maps-api-v3/api/js/67/4d/${file}.js` },
];
const unhandled = (frames: object[]) => ({
  exception: { values: [{ stacktrace: { frames }, mechanism: { handled: false } }] },
});

describe("isGoogleMapsInternalError", () => {
  it("matches unhandled errors thrown only inside Google Maps' own scripts", () => {
    expect(isGoogleMapsInternalError(unhandled(mapsFrames("main")))).toBe(true);
    expect(isGoogleMapsInternalError(unhandled(mapsFrames("map")))).toBe(true);
    expect(
      isGoogleMapsInternalError(
        unhandled([{ filename: "https://maps.googleapis.com/maps-api-v3/api/js/67/4d/marker.js" }]),
      ),
    ).toBe(true);
  });

  it("keeps errors with any of our frames on the stack", () => {
    const ours = [...mapsFrames("marker"), { filename: "app:///_next/static/chunks/src_components_sightings-map.js" }];
    expect(isGoogleMapsInternalError(unhandled(ours))).toBe(false);
  });

  it("keeps handled errors, errors without frames, and non-exception events", () => {
    expect(
      isGoogleMapsInternalError({
        exception: { values: [{ stacktrace: { frames: mapsFrames("map") }, mechanism: { handled: true } }] },
      }),
    ).toBe(false);
    expect(isGoogleMapsInternalError(unhandled([sentryWrapper]))).toBe(false);
    expect(isGoogleMapsInternalError(unhandled([]))).toBe(false);
    expect(isGoogleMapsInternalError({})).toBe(false);
  });
});

describe("beforeSend", () => {
  it("drops Google Maps internal errors and passes everything else through", () => {
    expect(beforeSend(unhandled(mapsFrames("main")))).toBeNull();
    const ours = unhandled([{ filename: "app:///_next/static/chunks/app.js" }]);
    expect(beforeSend(ours)).toBe(ours);
  });
});
