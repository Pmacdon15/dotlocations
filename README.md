# AB DOT Watch (Alberta DOT Locations)

Live map of DOT / CVSE check locations across Alberta — https://abdotwatch.com

- **Anyone can report**, signed in or not. Reports are anonymous. "Report a sighting near me" drops a
  draggable pin at your location; location sharing is optional — you can always tap the map instead.
- **Lifecycle** (from `last_confirmed_at`): red for 0–4 h, grey "unconfirmed" for 4–12 h, gone after 12 h.
  A new report within 500 m, or a "Still there" tap, restarts the clock — including on grey pins.
- **Google Maps**: every sighting has an "Open in Google Maps" link; `/sightings.kml` is a live feed for
  Google My Maps / Google Earth.
- **Facebook ingestion**: a Vercel Workflow reads public groups hourly through the ScrapeCreators API, prefilters
  posts, parses new ones with Claude Haiku 5.5 on the Claude API, geocodes them inside Alberta and
  merges them into the same pins.

- **SEO & AI crawler rate limiting**: canonical domain `https://abdotwatch.com`, XML sitemap (`/sitemap.xml`), wide-open `robots.txt` (`/robots.txt`), Open Graph / Twitter cards, Web App Manifest, and Schema.org JSON-LD. Known AI bots are allowed to crawl everything but rate-limited to **10 pulls per hour** (advised in `robots.txt` via `Crawl-delay: 360` + `Request-Rate: 10/1h` and enforced in `src/proxy.ts` with HTTP 429).

## Stack

Next.js 16 (Cache Components + PPR) · TypeScript · Tailwind · Neon Postgres · Clerk (optional sign-in) ·
Vercel Workflows · ScrapeCreators · Claude API · Google Maps JavaScript API.

## Environment variables

| Name | Where it comes from | Needed for |
| --- | --- | --- |
| `DATABASE_URL` | Neon project `dotlocations` | everything |
| `CRON_SECRET` | random; set in Vercel | `/api/cron/poll` |
| `ANTHROPIC_API_KEY` | Claude Console (platform.claude.com) | parsing Facebook posts (polls are skipped until set) |
| `SCRAPECREATORS_API_KEY` | scrapecreators.com account | Facebook ingestion (polls are skipped until set; ~1 credit per 3 posts read) |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk app (no organizations) | sign-in / profile stats (off until set) |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Google Cloud console — enable **Maps JavaScript API**; restrict the key to your domains (HTTP referrers) | the map (without it, only "report at my location" works) |
| `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` | Google Cloud console → Map Management (JavaScript, vector) | draggable / custom markers in production (falls back to `DEMO_MAP_ID`) |
| `RATE_LIMIT_SALT` | optional random string | hashing IPs for rate limits (falls back to `CRON_SECRET`) |

Locally, run `vercel env pull` to get one.

## Polling

`vercel.json` runs `/api/cron/poll` daily (works on any plan). It starts `pollSourcesForADay`, which polls
every enabled source in `src/lib/ingest/sources.ts`, then sleeps an hour, 24 times. Posts are deduped by
ID in `ingested_posts`, so nothing is parsed twice.

## Scripts

```bash
bun dev          # local dev
bun run test     # unit tests
bun run build    # production build
```

## Schema

`db/schema.sql` — `sightings`, `reports`, `ingested_posts`, `sighting_moves`, `ai_bot_rate_limits`.

Schema changes go in `db/migrations/NNNN_name.sql` (safe to re-run) and are also
folded into `db/schema.sql`. They are applied automatically: the production build
on Vercel runs `scripts/migrate.mjs` before `next build`, which applies any file
not yet listed in the `schema_migrations` table. If a migration fails, the build
fails and the current deployment stays live. Preview and local builds skip it.
