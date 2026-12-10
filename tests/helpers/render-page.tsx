import type { ReactElement } from "react";
import { prerender } from "react-dom/static";

// Pages render inside the root layout's wrapper. A host parent also matters to
// React: an aborted prerender drops `<Suspense>` boundaries at the very root.
const wrap = (page: ReactElement) => <div>{page}</div>;

/**
 * Renders only the static shell: request data never arrives (the mocked
 * `connection()` never resolves), so every hole shows its fallback, like the
 * HTML `next build` prerenders.
 */
export async function renderShell(page: ReactElement) {
  const controller = new AbortController();
  const result = prerender(wrap(page), { signal: controller.signal, onError: () => {} });
  // Let everything that doesn't wait on the request finish, then stop.
  await new Promise((resolve) => setTimeout(resolve, 20));
  controller.abort();
  const { prelude } = await result;
  return new Response(prelude).text();
}

/** The visible text of rendered HTML, with whitespace collapsed. */
export function textOf(html: string) {
  return (
    html
      .replace(/<script[\s\S]*?<\/script>/g, " ")
      .replace(/<template[\s\S]*?<\/template>/g, " ")
      // React separates adjacent text with `<!-- -->` and marks boundaries with comments.
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&#x27;|&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, " ")
      .trim()
  );
}
