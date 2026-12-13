"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

/** Shown only if the root layout itself fails; renders its own document without app styles. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
    // React's error boundary would otherwise swallow it: report it to Sentry.
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", maxWidth: 640, margin: "3rem auto", padding: "0 1rem" }}>
        <title>Something went wrong · Alberta DOT Locations</title>
        <h1 style={{ fontSize: "1.5rem" }}>Something went wrong</h1>
        <p>Alberta DOT Locations couldn&apos;t load right now. It&apos;s probably temporary.</p>
        <button type="button" onClick={() => retry()} style={{ padding: "0.5rem 0.75rem" }}>
          Try again
        </button>
      </body>
    </html>
  );
}
