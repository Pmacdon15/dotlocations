import { isAccountWideError } from "@/lib/ingest/account-error";
import type { Place } from "@/lib/ingest/geocode";
import type { SocialPost } from "@/lib/ingest/scrapecreators";
import {
  isAcceptedScaleReport,
  isAcceptedSighting,
  PLATFORM_LABELS,
  SOURCES,
  type Source,
  shouldPollSource,
} from "@/lib/ingest/sources";

/**
 * Polls the enabled sources that are due at this Alberta `hour` (or at half past
 * it), once. The cron starts one run per scheduled time (see `isPollHour`). Posts are
 * deduped by `(source_id, post_id)`, so an overlap between runs costs nothing
 * extra in AI calls.
 */
export async function pollSources(hour: number, halfPast = false) {
  "use workflow";

  const summary: Record<string, number> = {};
  for (const source of SOURCES.filter((s) => shouldPollSource(s, hour, halfPast))) {
    // A failing source or post (after its step retries) is logged and
    // skipped, so it can't end the run. Unrecorded posts are tried again
    // on the next poll.
    let batch: FetchBatch = { candidates: [], baselined: 0, stale: 0, prefiltered: 0 };
    try {
      batch = await fetchUnseenPosts(source);
    } catch (err) {
      console.error(`[poll] ${source.id}: fetching posts failed`, err);
      summary.fetch_failed = (summary.fetch_failed ?? 0) + 1;
      // Out of credits or a rejected key fails every source the same way, and
      // it has already gone to Sentry: stop here instead of trying the rest.
      if (isAccountWideError(err)) {
        summary.account_error = 1;
        break;
      }
    }
    if (batch.baselined) summary.baselined = (summary.baselined ?? 0) + batch.baselined;
    if (batch.stale) summary.stale = (summary.stale ?? 0) + batch.stale;
    if (batch.prefiltered) summary.prefiltered = (summary.prefiltered ?? 0) + batch.prefiltered;

    for (const post of batch.candidates) {
      try {
        const outcome = await processPost(source, post);
        summary[outcome] = (summary[outcome] ?? 0) + 1;
      } catch (err) {
        console.error(`[poll] ${source.id}: post ${post.id} failed`, err);
        summary.failed = (summary.failed ?? 0) + 1;
      }
    }
  }
  return summary;
}

type FetchBatch = {
  candidates: SocialPost[];
  baselined: number;
  stale: number;
  prefiltered: number;
};

async function fetchUnseenPosts(source: Source): Promise<FetchBatch> {
  "use step";
  const { fetchSourcePosts, safePostUrl } = await import("@/lib/ingest/scrapecreators");
  const { shouldParsePost } = await import("@/lib/ingest/prefilter");
  const { isTooOldToRead } = await import("@/lib/lifecycle");
  const { sql } = await import("@/lib/db");
  const db = sql();

  const [{ n, newest }] = (await db`
    select count(*)::int as n, max(posted_at) as newest from ingested_posts where source_id = ${source.id}
  `) as { n: number; newest: string | Date | null }[];
  const posts = await fetchSourcePosts(source, newest ? new Date(newest).toISOString() : null);
  if (posts.length === 0) {
    console.warn(`[poll] ${source.id}: ScrapeCreators returned no posts`);
    return { candidates: [], baselined: 0, stale: 0, prefiltered: 0 };
  }

  let baselined = 0;
  let unseen: SocialPost[];

  // First run for a source: posts with a readable time are processed (the
  // age check drops old ones); posts without one could be old, so they
  // are recorded as a baseline instead of pinned.
  if (n === 0) {
    for (const p of posts.filter((p) => !p.postedAt)) {
      const postUrl = safePostUrl(p.permalink, source.platform);
      await db`
        insert into ingested_posts (source_id, post_id, outcome, post_url)
        values (${source.id}, ${p.id}, 'baseline', ${postUrl})
        on conflict do nothing
      `;
      baselined++;
    }
    unseen = posts.filter((p) => p.postedAt);
  } else {
    // A post skipped as stale while still under 12 hours old (by the earlier
    // 4-hour cutoff) is read again, so it can still reach the map.
    const ids = posts.map((p) => p.id);
    const seen = (await db`
      select post_id from ingested_posts
      where source_id = ${source.id} and post_id = any(${ids})
        and not (outcome = 'stale' and posted_at > now() - interval '12 hours')
    `) as { post_id: string }[];
    const seenIds = new Set(seen.map((r) => r.post_id));
    unseen = posts.filter((p) => !seenIds.has(p.id));
  }

  // Record stale and prefiltered posts inside this fetch step so noisy feeds
  // don't spawn unnecessary per-post workflow steps or bloat the event log.
  const candidates: SocialPost[] = [];
  let stale = 0;
  let prefiltered = 0;
  const now = Date.now();

  for (const post of unseen) {
    const postedAt = post.postedAt ? new Date(post.postedAt) : new Date(now);
    const postUrl = safePostUrl(post.permalink, source.platform);
    let skipOutcome: "stale" | "prefiltered" | null = null;
    if (isTooOldToRead(postedAt, now)) {
      skipOutcome = "stale";
      stale++;
    } else if (!shouldParsePost(post.text, source)) {
      skipOutcome = "prefiltered";
      prefiltered++;
    }

    if (skipOutcome) {
      await db`
        insert into ingested_posts (source_id, post_id, posted_at, outcome, post_url)
        values (${source.id}, ${post.id}, ${postedAt.toISOString()}, ${skipOutcome}, ${postUrl})
        on conflict (source_id, post_id) do update set
          posted_at = excluded.posted_at, outcome = excluded.outcome, post_url = excluded.post_url
        where ingested_posts.outcome = 'stale'
          and ingested_posts.posted_at > now() - interval '12 hours'
      `;
    } else {
      candidates.push(post);
    }
  }

  return { candidates, baselined, stale, prefiltered };
}

type Outcome = "duplicate" | "stale" | "prefiltered" | "not_sighting" | "no_location" | "pinned" | "scale_status";

/** A sighting this close to the scale a post is about is the scale itself, not a second spot. */
const SAME_AS_SCALE_M = 1500;

async function processPost(source: Source, post: SocialPost): Promise<Outcome> {
  "use step";
  const { sql } = await import("@/lib/db");
  const { shouldParsePost } = await import("@/lib/ingest/prefilter");
  const { parsePost } = await import("@/lib/ingest/parse-post");
  const { geocodeInAlberta, snapToRoad } = await import("@/lib/ingest/geocode");
  const { locatePost } = await import("@/lib/ingest/locate-post");
  const { recordSighting } = await import("@/lib/record-sighting");
  const { isTooOldToRead, VISIBLE_FOR_MS } = await import("@/lib/lifecycle");
  const { STATUS_FRESH_FOR_MS } = await import("@/lib/scale-status");
  const { safePostUrl } = await import("@/lib/ingest/scrapecreators");
  const { recordScaleReport } = await import("@/lib/record-scale-report");
  const { getScale, scaleAtSpot, scaleTitle } = await import("@/lib/scales");
  const { distanceMeters } = await import("@/lib/geo");
  const { notifyScaleOpenSubscribers, notifySightingSubscribers } = await import("@/lib/push");
  const db = sql();
  const sourceId = source.id;
  const postUrl = safePostUrl(post.permalink, source.platform);
  const sourceContext = `${source.name} (${PLATFORM_LABELS[source.platform]})`;

  // Another run may have handled it already.
  const already = (await db`
    select 1 from ingested_posts
    where source_id = ${sourceId} and post_id = ${post.id}
      and not (outcome = 'stale' and posted_at > now() - interval '12 hours')
  `) as unknown[];
  if (already.length) return "duplicate";

  // A post we haven't seen before with no readable time appeared since the
  // last poll, so "now" is a close enough estimate.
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
    `;
    return outcome;
  };

  // Posts from the last 12 hours load onto the map: red if under 4 hours old,
  // grey (unconfirmed) after that. Older ones from today only go in History.
  const ageMs = Date.now() - postedAt.getTime();
  if (isTooOldToRead(postedAt)) return save("stale");
  if (!shouldParsePost(post.text, source)) return save("prefiltered");

  const parsed = await parsePost(post.text ?? "", sourceContext);

  // "Balzac scales open": a status for a known scale, not a new pin.
  const scale = isAcceptedScaleReport(parsed, source) && parsed.scale_id ? getScale(parsed.scale_id) : undefined;
  if (scale && parsed.scale_status) {
    const scaleOutcome = await recordScaleReport({
      scaleId: scale.id,
      status: parsed.scale_status,
      source: source.platform,
      postUrl,
      reportedAt: postedAt,
    });
    // Only alert people while the report still counts as the scale's status.
    if (scaleOutcome.status === "recorded" && parsed.scale_status === "open" && ageMs < STATUS_FRESH_FOR_MS) {
      await notifyScaleOpenSubscribers({
        id: scale.id,
        title: scaleTitle(scale),
        lat: scale.lat,
        lng: scale.lng,
        source: source.platform,
      }).catch((err) => console.warn(`[poll] ${sourceId}: scale push failed for ${scale.id}`, err));
    }
  }

  if (!isAcceptedSighting(parsed, source)) return save(scale ? "scale_status" : "not_sighting", parsed);

  const query =
    parsed.geocode_query ?? [parsed.road, parsed.nearest_cross_street_or_town, "Alberta"].filter(Boolean).join(", ");
  // Opus reads direction and "just before" the way a person would; the
  // geocoder is the fallback when it can't place the post or errors.
  let place: Place | null = await locatePost(post.text ?? "", parsed, sourceContext).catch((err) => {
    console.warn(`[poll] ${sourceId}: locating post ${post.id} with Claude failed`, err);
    return null;
  });
  place ??= query ? await geocodeInAlberta(query) : null;
  if (!place) return save(scale ? "scale_status" : "no_location", parsed);
  // Both place from memory or a town name; put the pin on the road the post names.
  place = await snapToRoad(place, parsed.road, parsed.direction);
  if (scale && distanceMeters(place, scale) < SAME_AS_SCALE_M) return save("scale_status", parsed);
  // A post placed right at a scale ("DOT at the Airdrie scale") means that scale is open.
  const atScale = scale ? undefined : scaleAtSpot(place);
  if (atScale) {
    const atScaleOutcome = await recordScaleReport({
      scaleId: atScale.id,
      status: "open",
      source: source.platform,
      postUrl,
      reportedAt: postedAt,
    });
    if (atScaleOutcome.status === "recorded" && ageMs < STATUS_FRESH_FOR_MS) {
      await notifyScaleOpenSubscribers({
        id: atScale.id,
        title: scaleTitle(atScale),
        lat: atScale.lat,
        lng: atScale.lng,
        source: source.platform,
      }).catch((err) => console.warn(`[poll] ${sourceId}: scale push failed for ${atScale.id}`, err));
    }
    return save("scale_status", { ...parsed, scale_id: atScale.id, scale_status: "open" });
  }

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
    source: source.platform,
    confirmedAt: postedAt,
  });
  // Nobody needs an alert for a spot that is already off the map.
  if (ageMs < VISIBLE_FOR_MS) {
    await notifySightingSubscribers({
      id: sightingId,
      lat: place.lat,
      lng: place.lng,
      label: label || null,
      road: parsed.road,
      direction: parsed.direction,
      source: source.platform,
    }).catch((err) => console.warn(`[poll] ${sourceId}: sighting push failed for ${sightingId}`, err));
  }
  return save("pinned", { ...parsed, placed_at: place.displayName }, sightingId);
}
