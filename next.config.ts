import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  experimental: {
    // Off on purpose. Tailwind's CSS is ~48 KB, and inlining it also copies it
    // twice into the RSC payload: the home page HTML went from 21 KB to 63 KB
    // gzipped, and parsing it added ~130 ms of mobile blocking time in Lighthouse.
    // One cached stylesheet request costs less.
    inlineCss: false,
    // A reused Turbopack disk cache has made Vercel builds run src/instrumentation.ts
    // through PostCSS ("CssSyntaxError: Unknown word SENTRY_TUNNEL") in pats-pretrips.
    // Production builds start clean instead; `next dev` keeps its cache.
    turbopackFileSystemCacheForBuild: false,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async redirects() {
    // The standalone scales directory was removed; the weigh scales list lives under the map.
    return [{ source: "/scales", destination: "/", permanent: true }];
  },
  async headers() {
    return [
      {
        // Browsers must always re-check the service worker so fixes roll out fast.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Service-Worker-Allowed", value: "/" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default withSentryConfig(withWorkflow(nextConfig), {
  org: "pat-mac",
  project: "dotlocations",
  // Source maps upload only when SENTRY_AUTH_TOKEN is set (on Vercel), so stack
  // traces in Sentry, and the issues Claude fixes, show real code.
  authToken: process.env.SENTRY_AUTH_TOKEN,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
  silent: !process.env.CI,
  telemetry: false,
  // Errors only (see src/lib/sentry.ts): drop the tracing, replay and debug-log
  // code from the browser bundle. It was the largest script on the page and
  // the main source of mobile main-thread blocking time in Lighthouse.
  bundleSizeOptimizations: {
    excludeDebugStatements: true,
    excludeTracing: true,
    excludeReplayIframe: true,
    excludeReplayShadowDom: true,
    excludeReplayWorker: true,
  },
});
