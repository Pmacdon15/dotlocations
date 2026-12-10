import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const alias = {
  "@": fileURLToPath(new URL("./src", import.meta.url)),
  "server-only": fileURLToPath(new URL("./tests/server-only-stub.ts", import.meta.url)),
};

export default defineConfig({
  resolve: { alias },
  test: {
    // CI runs each project as its own job (`--project unit` / `--project integration` / `--project build`).
    projects: [
      { resolve: { alias }, test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      { resolve: { alias }, test: { name: "integration", include: ["tests/integration/**/*.test.{ts,tsx}"] } },
      // Checks `next build` output; run with `bun run test:build`.
      { resolve: { alias }, test: { name: "build", include: ["tests/build/**/*.test.ts"] } },
    ],
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/app/.well-known/**"],
      reporter: ["text", "json-summary", "html"],
    },
  },
});
