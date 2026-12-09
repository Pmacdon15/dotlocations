# Alberta DOT Locations

Live map of DOT / CVSE check locations across Alberta — https://dotlocations.patmac.ca

- **Anyone can report**, signed in or not. Reports are anonymous.
- **Lifecycle** (from `last_confirmed_at`): red for 0–4 h, grey "unconfirmed" for 4–12 h, gone after 12 h.
  A new report within 500 m, or a "Still there" tap, restarts the clock — including on grey pins.
- **Google Maps**: every sighting has an "Open in Google Maps" link; `/sightings.kml` is a live feed for
  Google My Maps / Google Earth.
- **Facebook ingestion**: a Vercel Workflow opens public groups hourly with Playwright (headless Chromium), prefilters
  posts, parses new ones with Claude Haiku through Vercel AI Gateway, geocodes them inside Alberta and
  merges them into the same pins.

## Stack

Next.js 16 (Cache Components + PPR) · TypeScript · Tailwind · Neon Postgres · Clerk (optional sign-in) ·
Vercel Workflows · Playwright · Vercel AI Gateway · Leaflet + OpenStreetMap.

## Environment variables

| Name | Where it comes from | Needed for |
| --- | --- | --- |
| `DATABASE_URL` | Neon project `dotlocations` | everything |
| `CRON_SECRET` | random; set in Vercel | `/api/cron/poll` |
| `FACEBOOK_COOKIES` | optional; JSON cookie export from a logged-in browser | private groups / getting past the login wall (uses that account) |
| `CHROMIUM_PATH` | optional, local dev only | a local Chrome/Chromium for Playwright; Vercel uses `@sparticuz/chromium` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk app (no organizations) | sign-in / profile stats (off until set) |
| `RATE_LIMIT_SALT` | optional random string | hashing IPs for rate limits (falls back to `CRON_SECRET`) |

No Anthropic key is needed on Vercel: AI Gateway authenticates with the project's OIDC token.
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

`db/schema.sql` — `sightings`, `reports`, `ingested_posts`.
