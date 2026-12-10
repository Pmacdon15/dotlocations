import { sleep } from "workflow";
import { SOURCES, type Source } from "@/lib/ingest/sources";
import type { GroupPost } from "@/lib/ingest/scrapecreators";
import type { Place } from "@/lib/ingest/geocode";

/**
 * Polls every source about once an hour, `polls` times. The daily cron (works
 * on any Vercel plan) starts a 24-poll run; the post-deploy kick starts one
 * that lasts until the next cron. Posts are deduped by ID, so an overlap
 * between runs costs nothing extra in AI calls.
 */
export async function pollSourcesForADay(polls = 24) {
  "use workflow";

  const summary: Record<string, number> = {};
  for (let i = 0; i < polls; i++) {
    for (const source of SOURCES.filter((s) => s.enabled)) {
      // A failing source or post (after its step retries) is logged and
      // skipped, so it can't end the run. Unrecorded posts are tried again
      // on the next poll.
      let posts: GroupPost[] = [];
      try {
        posts = await fetchUnseenPosts(source);
      } catch (err) {
        console.error(`[poll] ${source.id}: fetching posts failed`, err);
        summary.fetch_failed = (summary.fetch_failed ?? 0) + 1;
      }
      for (const post of posts) {
        try {
          const outcome = await processPost(source.id, post);
          summary[outcome] = (summary[outcome] ?? 0) + 1;
        } catch (err) {
          console.error(`[poll] ${source.id}: post ${post.id} failed`, err);
          summary.failed = (summary.failed ?? 0) + 1;
        }
      }
    }
    if (i < polls - 1) await sleep("1h");
  }
  return summary;
}

async function fetchUnseenPosts(source: Source): Promise<GroupPost[]> {
  "use step";
  const { fetchGroupPosts } = await import("@/lib/ingest/scrapecreators");
  const { sql } = await import("@/lib/db");
  const db = sql();

  const posts = await fetchGroupPosts(source.groupUrl, { maxPosts: source.postsPerPoll });
  if (posts.length === 0) {
    console.warn(`[poll] ${source.id}: ScrapeCreators returned no posts`);
    return [];
  }

  // First run for a source: posts with a readable time are processed (the
  // 12-hour check drops old ones); posts without one could be old, so they
  // are recorded as a baseline instead of pinned.
  const [{ n }] = (await db`
    select count(*)::int as n from ingested_posts where source_id = ${source.id}
  `) as { n: number }[];
  if (n === 0) {
    for (const p of posts.filter((p) => !p.postedAt)) {
      await db`
        insert into ingested_posts (source_id, post_id, outcome)
        values (${source.id}, ${p.id}, 'baseline')
        on conflict do nothing
      `;
    }
    return posts.filter((p) => p.postedAt);
  }

  // A post skipped as stale while still under 12 hours old (by the earlier
  // 4-hour cutoff) is read again, so it can still reach the map.
  const ids = posts.map((p) => p.id);
  const seen = (await db`
    select post_id from ingested_posts
    where source_id = ${source.id} and post_id = any(${ids})
      and not (outcome = 'stale' and posted_at > now() - interval '12 hours')
      -- A miss saved by an older deployment's run (before Claude placed posts)
      -- is tried again while it could still show on the map.
      and not (outcome = 'no_location' and posted_at > now() - interval '12 hours'
               and coalesce(parsed->>'locator', '') <> 'claude')
  `) as { post_id: string }[];
  const seenIds = new Set(seen.map((r) => r.post_id));
  return posts.filter((p) => !seenIds.has(p.id));
}

type Outcome = "duplicate" | "stale" | "prefiltered" | "not_sighting" | "no_location" | "pinned";

async function processPost(sourceId: string, post: GroupPost): Promise<Outcome> {
  "use step";
  const { sql } = await import("@/lib/db");
  const { mentionsAlbertaRoad } = await import("@/lib/ingest/prefilter");
  const { parsePost } = await import("@/lib/ingest/parse-post");
  const { geocodeInAlberta } = await import("@/lib/ingest/geocode");
  const { locatePost } = await import("@/lib/ingest/locate-post");
  const { recordSighting } = await import("@/lib/record-sighting");
  const { VISIBLE_FOR_MS } = await import("@/lib/lifecycle");
  const { safeFacebookUrl } = await import("@/lib/ingest/scrapecreators");
  const db = sql();
  const postUrl = safeFacebookUrl(post.permalink);

  // Another run may have handled it already.
  const already = (await db`
    select 1 from ingested_posts
    where source_id = ${sourceId} and post_id = ${post.id}
      and not (outcome = 'stale' and posted_at > now() - interval '12 hours')
      -- A miss saved by an older deployment's run (before Claude placed posts)
      -- is tried again while it could still show on the map.
      and not (outcome = 'no_location' and posted_at > now() - interval '12 hours'
               and coalesce(parsed->>'locator', '') <> 'claude')
  `) as unknown[];
  if (already.length) return "duplicate";

  // A post we haven't seen before with no readable time appeared since the
  // last hourly poll, so "now" is a close enough estimate.
  const postedAt = post.postedAt ? new Date(post.postedAt) : new Date();
  const save = async (outcome: Outcome, parsed: unknown = null, sightingId: string | null = null) => {
    await db`
      insert into ingested_posts (source_id, post_id, posted_at, outcome, parsed, sighting_id, post_url)
      values (${sourceId}, ${post.id}, ${postedAt.toISOString()}, ${outcome},
              ${parsed ? JSON.stringify(parsed) : null}, ${sightingId}, ${postUrl})
      on conflict (source_id, post_id) do update set
        posted_at = excluded.posted_at, outcome = excluded.outcome,
        parsed = excluded.parsed, sighting_id = excluded.sighting_id,
        post_url = excluded.post_url
      where (ingested_posts.outcome = 'stale'
          and ingested_posts.posted_at > now() - interval '12 hours')
        -- Two overlapping runs can race on a post: when this one pinned it,
        -- keep the link to its sighting even if the other saved a miss first.
        or (excluded.outcome = 'pinned' and ingested_posts.sighting_id is null)
        or (ingested_posts.outcome = 'no_location'
          and coalesce(ingested_posts.parsed->>'locator', '') <> 'claude')
    `;
    return outcome;
  };

  // Posts from the last 12 hours load onto the map: red if under 4 hours old,
  // grey (unconfirmed) after that. Older ones would already be gone, so skip them.
  if (Date.now() - postedAt.getTime() > VISIBLE_FOR_MS) return save("stale");
  if (!mentionsAlbertaRoad(post.text)) return save("prefiltered");

  const parsed = await parsePost(post.text ?? "");
  if (!parsed.is_dot_sighting || parsed.confidence < 0.4) return save("not_sighting", parsed);

  const query =
    parsed.geocode_query ??
    [parsed.road, parsed.nearest_cross_street_or_town, "Alberta"].filter(Boolean).join(", ");
  // Opus reads direction and "just before" the way a person would; the
  // geocoder is the fallback when it can't place the post or errors.
  let place: Place | null = await locatePost(post.text ?? "", parsed).catch((err) => {
    console.warn(`[poll] ${sourceId}: locating post ${post.id} with Claude failed`, err);
    return null;
  });
  place ??= query ? await geocodeInAlberta(query) : null;
  if (!place) return save("no_location", { ...parsed, locator: "claude" });

  const label = [parsed.road, parsed.direction, parsed.relative_position, parsed.nearest_cross_street_or_town]
    .filter(Boolean)
    .join(" ");
  const { sightingId } = await recordSighting({
    lat: place.lat,
    lng: place.lng,
    label: label || null,
    road: parsed.road,
    direction: parsed.direction,
    lowConfidence: parsed.confidence < 0.7 || !place.precise,
    source: "facebook",
    confirmedAt: postedAt,
  });
  return save("pinned", { ...parsed, locator: "claude", placed_at: place.displayName }, sightingId);
}
