import "server-only";
import type { Browser, BrowserContext, Page } from "playwright-core";

export type GroupPost = {
  id: string;
  text: string | null;
  /** Best estimate of when it was posted; null when the page didn't say. */
  postedAt: string | null;
  permalink: string | null;
};

/**
 * Opens a public Facebook group in headless Chromium and reads the newest posts.
 *
 * Runs logged out by default. If FACEBOOK_COOKIES is set (a JSON array of
 * cookies exported from a logged-in browser), they are loaded first so private
 * groups and longer feeds work — note this uses that account's session.
 *
 * On Vercel it uses @sparticuz/chromium (a Chromium build that fits a
 * function). Locally set CHROMIUM_PATH to any Chrome/Chromium binary.
 */
export async function scrapeGroupPosts(
  groupUrl: string,
  { maxPosts = 10, scrolls = 4 }: { maxPosts?: number; scrolls?: number } = {},
): Promise<GroupPost[]> {
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({
      locale: "en-CA",
      timezoneId: "America/Edmonton",
      viewport: { width: 1280, height: 2000 },
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
    });
    await addSessionCookies(context);
    const page = await context.newPage();

    const url = new URL(groupUrl);
    url.searchParams.set("sorting_setting", "CHRONOLOGICAL");
    await page.goto(url.toString(), { waitUntil: "domcontentloaded", timeout: 45_000 });
    await dismissLoginWall(page);
    await page.waitForSelector('[role="feed"], [role="article"]', { timeout: 20_000 }).catch(() => {});

    for (let i = 0; i < scrolls; i++) {
      await page.mouse.wheel(0, 2500);
      await page.waitForTimeout(1200);
      await dismissLoginWall(page);
    }
    await expandSeeMore(page);

    const raw = await page.evaluate(extractPostsInPage, groupIdFrom(groupUrl));
    const now = Date.now();
    const seen = new Set<string>();
    return raw
      .filter((p) => p.id && !seen.has(p.id) && seen.add(p.id))
      .slice(0, maxPosts)
      .map((p) => ({
        id: p.id,
        text: p.text?.trim() || null,
        postedAt: parseFacebookTime(p.timeText, p.timeLabel, now),
        permalink: p.permalink,
      }));
  } finally {
    await browser.close();
  }
}

async function launchBrowser(): Promise<Browser> {
  const { chromium: playwright } = await import("playwright-core");
  if (process.env.CHROMIUM_PATH) {
    return playwright.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true });
  }
  const { default: chromium } = await import("@sparticuz/chromium");
  return playwright.launch({
    executablePath: await chromium.executablePath(),
    args: chromium.args,
    headless: true,
  });
}

async function addSessionCookies(context: BrowserContext) {
  const raw = process.env.FACEBOOK_COOKIES;
  if (!raw) return;
  type ExportedCookie = { name: string; value: string; domain?: string; path?: string; secure?: boolean; httpOnly?: boolean; expirationDate?: number };
  const cookies = (JSON.parse(raw) as ExportedCookie[]).map((c) => ({
    name: c.name,
    value: c.value,
    domain: c.domain ?? ".facebook.com",
    path: c.path ?? "/",
    secure: c.secure ?? true,
    httpOnly: c.httpOnly ?? false,
    expires: c.expirationDate ? Math.floor(c.expirationDate) : -1,
  }));
  await context.addCookies(cookies);
}

/** Facebook overlays a sign-in prompt for logged-out visitors; close it if present. */
async function dismissLoginWall(page: Page) {
  const close = page.locator('[role="dialog"] [aria-label="Close"]').first();
  if (await close.isVisible().catch(() => false)) await close.click().catch(() => {});
  await page.keyboard.press("Escape").catch(() => {});
}

async function expandSeeMore(page: Page) {
  const buttons = page.locator('[role="article"] [role="button"]:text-is("See more")');
  const count = Math.min(await buttons.count().catch(() => 0), 15);
  for (let i = 0; i < count; i++) await buttons.nth(i).click({ timeout: 1500 }).catch(() => {});
}

function groupIdFrom(groupUrl: string): string {
  return groupUrl.match(/groups\/([^/?#]+)/)?.[1] ?? "";
}

type RawPost = {
  id: string;
  text: string | null;
  permalink: string | null;
  timeText: string | null;
  timeLabel: string | null;
};

/** Runs inside the page. Facebook's markup changes often, so this tries several anchors. */
export function extractPostsInPage(groupId: string): RawPost[] {
  const postLink = /\/groups\/[^/]+\/(?:posts|permalink)\/(\d+)/;
  const articles = Array.from(
    document.querySelectorAll<HTMLElement>('[role="feed"] > div, [role="article"]'),
  ).filter((el) => !el.parentElement?.closest('[role="article"]')); // skip comments

  const out: RawPost[] = [];
  const seen = new Set<string>();
  for (const el of articles) {
    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>("a[href]"));
    const link = links.find((a) => postLink.test(a.href));
    const id = link?.href.match(postLink)?.[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const message =
      el.querySelector<HTMLElement>('[data-ad-rendering-role="story_message"]') ??
      el.querySelector<HTMLElement>('[data-ad-comet-preview="message"]') ??
      el.querySelector<HTMLElement>('[data-ad-preview="message"]') ??
      el.querySelector<HTMLElement>('div[dir="auto"]');

    out.push({
      id,
      text: message?.innerText ?? null,
      permalink: groupId ? `https://www.facebook.com/groups/${groupId}/posts/${id}/` : link!.href,
      timeText: link?.innerText ?? null,
      timeLabel: link?.getAttribute("aria-label") ?? link?.querySelector("[aria-label]")?.getAttribute("aria-label") ?? null,
    });
  }
  return out;
}

/**
 * Turns Facebook's relative timestamps ("Just now", "5m", "2 hrs", "Yesterday at
 * 3:10 PM", "December 8 at 9:15 AM") into an ISO time. Returns null if unknown.
 */
export function parseFacebookTime(
  text: string | null | undefined,
  label: string | null | undefined,
  now: number,
): string | null {
  for (const raw of [text, label]) {
    const s = raw?.trim().toLowerCase();
    if (!s) continue;
    if (/^(just now|now)$/.test(s)) return new Date(now).toISOString();
    const rel = s.match(/^(\d+)\s*(s|sec|secs|m|min|mins|minutes?|h|hr|hrs|hours?|d|days?|w|wks?|weeks?)\b/);
    if (rel) {
      const n = Number(rel[1]);
      const unit = rel[2][0];
      const ms = { s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5 }[unit as "s" | "m" | "h" | "d" | "w"];
      return new Date(now - n * ms).toISOString();
    }
    if (s.startsWith("yesterday")) return new Date(now - 864e5).toISOString();
  }
  return null;
}
