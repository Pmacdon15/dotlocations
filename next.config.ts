import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Headless Chromium for Facebook ingestion; keep it out of the bundle.
  serverExternalPackages: ["playwright-core", "@sparticuz/chromium"],
  // Files loaded at runtime by a computed path, which tracing misses: the
  // compressed Chromium binary, and playwright-core's browsers.json (read via
  // require(path.join(packageRoot, "browsers.json"))). Steps run in the flow route.
  outputFileTracingIncludes: {
    "/.well-known/workflow/v1/flow": [
      "./node_modules/@sparticuz/chromium/bin/**",
      "./node_modules/playwright-core/browsers.json",
    ],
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
