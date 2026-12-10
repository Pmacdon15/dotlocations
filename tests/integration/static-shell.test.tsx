import { readdirSync } from "node:fs";
import path from "node:path";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { renderShell, textOf } from "../helpers/render-page";

/*
 * Every page in `src/app`, found on disk, so a new page is covered without
 * touching this file. During `next build` the request is unknown: here
 * `connection()` never resolves, which is what each Suspense hole waits on
 * first. Each page must still produce a useful static shell without touching
 * the session or the database.
 */

const connection = vi.hoisted(() => vi.fn(() => new Promise<void>(() => {})));
const auth = vi.hoisted(() => vi.fn());
const sql = vi.hoisted(() => vi.fn());

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection,
}));
vi.mock("@clerk/nextjs/server", () => ({ auth }));
vi.mock("@clerk/nextjs", () => ({
  ClerkProvider: ({ children }: { children: unknown }) => children,
  SignInButton: ({ children }: { children: unknown }) => children,
  UserButton: () => null,
  useAuth: () => ({ isLoaded: false, isSignedIn: false }),
}));
vi.mock("@/lib/db", () => ({ sql }));
vi.mock("next/cache", () => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  updateTag: vi.fn(),
  revalidateTag: vi.fn(),
}));

const APP_DIR = path.resolve(__dirname, "../../src/app");

function findPages(dir: string, route = ""): { route: string; file: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // `.well-known` and `_private` folders aren't app pages; `(group)` adds no URL segment.
      if (entry.name.startsWith("_") || entry.name.startsWith(".")) return [];
      const segment = /^\(.*\)$/.test(entry.name) ? "" : `/${entry.name}`;
      return findPages(full, route + segment);
    }
    return /^page\.(tsx|ts|jsx|js)$/.test(entry.name) ? [{ route: route || "/", file: full }] : [];
  });
}

const pages = findPages(APP_DIR);

async function shellOf(file: string) {
  const { default: Page } = (await import(file)) as { default: () => ReactElement };
  return renderShell(Page());
}

afterEach(() => {
  auth.mockClear();
  sql.mockClear();
});

describe("static shell", () => {
  it("finds the app's pages", () => {
    const routes = pages.map((p) => p.route);
    for (const route of ["/", "/history", "/faq", "/profile", "/privacy", "/terms"]) {
      expect(routes).toContain(route);
    }
  });

  describe.each(pages)("$route", ({ file }) => {
    it("renders its shell without the session or the database", async () => {
      await shellOf(file);
      expect(auth).not.toHaveBeenCalled();
      expect(sql).not.toHaveBeenCalled();
    });

    it("puts its heading in the shell", async () => {
      const html = await shellOf(file);
      expect(html).toMatch(/<h1[\s>]/);
      expect(textOf(html).length).toBeGreaterThan(0);
    });
  });

  it("keeps the home page's heading, map frame, and bottom instructions in the shell (without the FAQ)", async () => {
    const html = await shellOf(path.join(APP_DIR, "page.tsx"));
    const text = textOf(html);
    expect(text).toContain("DOT sightings across Alberta");
    expect(text).toContain("Current sightings"); // the explorer skeleton's heading
    expect(text).toContain("Red pins were reported or confirmed in the last 4 hours.");
    expect(text.indexOf("Red pins were reported or confirmed in the last 4 hours.")).toBeGreaterThan(
      text.indexOf("Current sightings"),
    );
    expect(text).not.toContain("About AB DOT Watch & FAQ");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('href="/history"');
  });

  it("keeps the history page's heading, view tabs, and skeleton in the shell", async () => {
    const html = await shellOf(path.join(APP_DIR, "history/page.tsx"));
    const text = textOf(html);
    expect(text).toContain("DOT sighting history across Alberta");
    expect(text).toContain("Sightings at selected time");
    expect(text).toContain("Historical snapshots replay the same pin rules as the live map");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/history"');
  });

  it("links to the History page from the site header", async () => {
    const html = await renderShell(<SiteHeader />);
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/history"');
  });

  it("renders the FAQ page in its static shell", async () => {
    const html = await shellOf(path.join(APP_DIR, "faq/page.tsx"));
    const text = textOf(html);
    expect(text).toContain("About AB DOT Watch & FAQ");
    expect(text).toContain("How long do Alberta DOT and CVSE sightings stay on the map?");
  });

  it("links to the FAQ page from the footer", async () => {
    const html = await renderShell(<SiteFooter />);
    expect(html).toContain('href="/faq"');
  });

  it("keeps the profile heading and stat labels in the shell, the values in a hole", async () => {
    const text = textOf(await shellOf(path.join(APP_DIR, "profile/page.tsx")));
    expect(text).toContain("Your profile");
    for (const label of ["Status", "Reports", "Days active", "Last report"]) expect(text).toContain(label);
    expect(text).not.toContain("Sign in (top right)");
    expect(text).not.toContain("Sign-in isn't switched on yet");
  });
});
