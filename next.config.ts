import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Headless Chromium for Facebook ingestion; keep it out of the bundle.
  serverExternalPackages: ["playwright-core", "@sparticuz/chromium"],
  // The compressed Chromium binary is loaded at runtime, so tracing misses it.
  outputFileTracingIncludes: {
    "/.well-known/workflow/v1/flow": ["./node_modules/@sparticuz/chromium/bin/**"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withWorkflow(nextConfig);
