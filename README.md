# AB DOT Watch (Alberta DOT Locations)

Live map of DOT / CVSE check locations across Alberta — https://www.abdotwatch.com

- **Anyone can report** — no accounts or sign-ins. Reports are anonymous. "Report a sighting near me" drops a
  draggable pin at your location; location sharing is optional — you can always tap the map instead.
- **Lifecycle** (from `last_confirmed_at`): red for 0–4 h, grey "unconfirmed" for 4–12 h, gone after 12 h.
  A new report within 500 m, or a "Still there" tap, restarts the clock — including on grey pins.
- **Weigh scales**: Alberta's 41 fixed scales (staffed VIS and unstaffed MIS sites) come from the official
  [station list](https://www.alberta.ca/commercial-vehicle-inspection-stations-offices), kept in
  `src/lib/scales.ts`. Visitors and parsed social posts ("Balzac scales open") report them open or closed: the
  status lasts 3 hours, and the last 90 days of reports show each scale's usual hours by weekday.
- **Google Maps**: every sighting and scale has an "Open in Google Maps" link.
- **Social ingestion**: a Vercel Workflow polls public sources (Facebook groups, Reddit, X, Instagram,
  Threads, and TikTok) on priority cadences through the ScrapeCreators API, prefilters posts,
  parses new ones with Claude Haiku 5.5 on the Claude API, places them inside Alberta (via Claude Opus
  with OpenStreetMap Nominatim & Overpass fallback) and merges them into the same pins.

- **SEO & AI crawler rate limiting**: canonical domain `https://www.abdotwatch.com` (the apex redirects to `www`), XML sitemap (`/sitemap.xml`), wide-open `robots.txt` (`/robots.txt`), Open Graph / Twitter cards, Web App Manifest, and Schema.org JSON-LD. Known AI bots are allowed to crawl everything but rate-limited to **10 pulls per hour** (advised in `robots.txt` via `Crawl-delay: 360` + `Request-Rate: 10/1h` and enforced in `src/proxy.ts` with HTTP 429).

## Stack

Next.js 16 (Cache Components + PPR) · TypeScript · Tailwind · Neon Postgres · Vercel Workflows · ScrapeCreators ·
Claude API · Google Maps JavaScript API · Web Push (`web-push`).

## Quick start (local setup)

### Prerequisites

- [Bun](https://bun.sh/) (v1.4+)
- Node.js 22+ (required by `scripts/migrate.mjs` for built-in `WebSocket`)

### 1. Clone and install

```bash
git clone https://github.com/Pmacdon15/dotlocations.git
cd dotlocations
bun install
```

### 2. Configure environment variables

Create a `.env.local` file in the project root (or run `vercel env pull` if you are collaborating on an existing
Vercel project). Follow [Getting API keys & services](#getting-api-keys--services) below to obtain each value.

```dotenv
# Required — Neon Postgres
DATABASE_URL="postgresql://user:password@ep-example.us-east-2.aws.neon.tech/neondb?sslmode=require"

# Required for the interactive map (without it, only "report at my location" works)
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY="AIza..."
# Optional locally (falls back to DEMO_MAP_ID); recommended in production
NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID=""

# Optional — automated Facebook group ingestion (skipped until both keys + CRON_SECRET are set)
CRON_SECRET=""
ANTHROPIC_API_KEY=""
SCRAPECREATORS_API_KEY=""

# Optional — radius-based Web Push alerts (generate with `bunx web-push generate-vapid-keys`)
NEXT_PUBLIC_VAPID_PUBLIC_KEY=""
VAPID_PRIVATE_KEY=""
VAPID_SUBJECT="https://abdotwatch.com"

# Optional — salt for hashing IPs for rate limiting (falls back to CRON_SECRET)
RATE_LIMIT_SALT=""
```

### 3. Initialize the database

Run [`db/schema.sql`](db/schema.sql) once against your Neon database using the Neon SQL Editor or `psql`:

```bash
psql "$DATABASE_URL" -f db/schema.sql
```

To apply any incremental migrations manually later:

```bash
bun run migrate
```

### 4. Start the dev server

```bash
bun dev
```

Open [http://localhost:3000](http://localhost:3000).

## Getting API keys & services

Only **Neon Postgres** is strictly required to boot the app, and **Google Maps** is needed to display the
interactive map. Everything else is optional and turns on automatically once its keys are set.

### 1. Neon Postgres (`DATABASE_URL`) — required

1. Create an account at [neon.tech](https://neon.tech/) and create a new project.
2. Open **Connect** in your project dashboard and copy the Postgres connection string (with `?sslmode=require`).
3. Set it as `DATABASE_URL` in `.env.local` (and in your hosting provider's environment variables).
4. Open the **SQL Editor** in Neon and run the contents of [`db/schema.sql`](db/schema.sql) to create the tables.

### 2. Google Maps (`NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID`) — required for the map

1. Go to the [Google Cloud Console](https://console.cloud.google.com/), create or select a project, and attach a
   billing account (Google Maps Platform includes a monthly free usage tier).
2. Open **APIs & Services → Library**, search for **Maps JavaScript API**, and click **Enable**.
3. Open **APIs & Services → Credentials → Create Credentials → API key** and copy the key into
   `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`.
4. Restrict the key before deploying:
   - Under **Application restrictions**, select **Websites (HTTP referrers)** and allow your domains (e.g.
     `http://localhost:3000/*` for local development and `https://your-domain.com/*` for production).
   - Under **API restrictions**, restrict the key to **Maps JavaScript API**.
5. _(Recommended for production)_ To use custom/draggable Advanced Markers without `DEMO_MAP_ID`, open
   **Google Maps Platform → Map Management → Create Map ID**, choose **JavaScript** and **Vector**, and paste the
   generated Map ID into `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID`.

### 3. Anthropic / Claude API (`ANTHROPIC_API_KEY`) — optional (social ingestion)

Used to parse scraped social posts into structured locations using `claude-haiku-5-5` and place them with `claude-opus-5-5`.

1. Sign in at the [Claude Console](https://platform.claude.com/) and add billing/credits.
2. Go to **API Keys → Create Key**, give it a name, and copy the key into `ANTHROPIC_API_KEY`.

### 4. ScrapeCreators (`SCRAPECREATORS_API_KEY`) — optional (social ingestion)

Used to read recent public posts across Facebook groups, Reddit, X, Instagram, Threads, Bluesky, and TikTok.

1. Sign up at [scrapecreators.com](https://scrapecreators.com/) and purchase credits or a plan.
2. Copy your API key from the dashboard and set it as `SCRAPECREATORS_API_KEY`.
3. Configure which sources to poll (and their cadences) in [`src/lib/ingest/sources.ts`](src/lib/ingest/sources.ts).

### 5. Cron & rate-limit secrets (`CRON_SECRET`, `RATE_LIMIT_SALT`) — optional

- Generate a random token for `CRON_SECRET`:

  ```bash
  openssl rand -hex 32
  ```
- In Vercel, adding `CRON_SECRET` automatically sends `Authorization: Bearer $CRON_SECRET` to `/api/cron/poll` when
  the half-hourly cron in [`vercel.json`](vercel.json) runs.
- Optionally generate a separate random string for `RATE_LIMIT_SALT` (used to salt hashed client IPs for rate
  limiting; falls back to `CRON_SECRET`).

## Environment variables reference

| Name                                                | Where it comes from                                                        | Needed for                                                                                                         |
| --------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                                      | Neon Postgres connection string                                            | everything                                                                                                         |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`                   | Google Cloud Console (**Maps JavaScript API**, HTTP-referrer restricted)   | the interactive map (without it, only "report at my location" works)                                               |
| `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID`                    | Google Cloud Console → Map Management (JavaScript, Vector)                 | draggable / custom markers in production (falls back to `DEMO_MAP_ID`)                                             |
| `CRON_SECRET`                                       | random hex string (`openssl rand -hex 32`); set in Vercel & GitHub Actions | `/api/cron/poll`                                                                                                   |
| `ANTHROPIC_API_KEY`                                 | Claude Console (`platform.claude.com`)                                     | parsing & placing social posts (polls are skipped until set)                                                       |
| `SCRAPECREATORS_API_KEY`                            | `scrapecreators.com` dashboard                                             | social ingestion across Facebook, Reddit, X, Instagram, Threads, Bluesky, and TikTok (polls are skipped until set) |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | `bunx web-push generate-vapid-keys`                                        | radius-based Web Push notifications (off until set)                                                                |
| `VAPID_SUBJECT`                                     | `https://abdotwatch.com` or `mailto:...`                                   | Web Push VAPID contact identifier (defaults to site URL)                                                           |
| `RATE_LIMIT_SALT`                                   | optional random string                                                     | hashing IPs for rate limits (falls back to `CRON_SECRET`)                                                          |
| `NEXT_PUBLIC_SENTRY_DSN`                            | Sentry project `pat-mac/dotlocations` → Client Keys                        | error reporting to Sentry (off until set)                                                                          |
| `SENTRY_AUTH_TOKEN`                                 | Sentry organization token (`sntrys_…`), Vercel only                        | readable stack traces (source map upload at build)                                                                 |

## Polling

`vercel.json` calls `/api/cron/poll` every half hour (crons this frequent need the Vercel Pro plan). The route polls on an
Alberta-time schedule (`America/Edmonton`, so it follows Alberta's UTC offset through the year): every half hour from 6 am to 6 pm, then at
10 pm and 2 am; other times return without polling. Each poll starts `pollSources`, which reads the enabled
sources in `src/lib/ingest/sources.ts` that are due. In the daytime each source keeps its cadence (`everyPolls`:
every half hour for primary Facebook, Reddit, and X; every 2 h for lower-signal Facebook Q&A, Instagram, and Threads;
every 4 h for TikTok); the night polls read every enabled source. Posts are deduped by `(source_id, post_id)` in `ingested_posts`,
so nothing is parsed twice. Facebook's logged-out view sometimes serves a days-old copy of a group (ScrapeCreators can't prevent it): when
nothing in it is as new as the newest post already saved, it is asked for again up to 3 times (after 3, 8 and 15 seconds) and the
newest read is used. Sentry hears about it only once a source has come back old for 3 hours and at least 4 polls in a row
(tracked in `feed_staleness`). If ScrapeCreators refuses the account (401 key rejected, 402 out of credits, 403 access denied), the
fetch step fails at once with no retries and the error goes to Sentry, grouped by status and day, so the Sentry poll opens one issue; a 401 or 402
also ends that poll, since every other source would fail the same way. A post missed by earlier polls is still used: within 12 hours it goes on
the map, and later the same Alberta day it is added to History without an alert. Whenever a scan pins a sighting or detects an open weigh scale (or a visitor
submits one manually), everyone with an enabled push subscription whose radius covers that location receives
a Web Push alert (deduped via `push_deliveries`).

## Scripts

```bash
bun dev           # local dev
bun run test             # unit + integration tests
bun run test:unit        # tests/unit only
bun run test:integration # tests/integration only (route handlers, static shells)
bun run test:build       # next build, then check no page is ƒ (fully dynamic)
bun run test:coverage    # all tests with a coverage report in coverage/
bun run typecheck        # next typegen + TypeScript check
bun run lint             # ESLint
bun run check            # Biome lint + format check
bun run format           # apply Biome's safe fixes
bun run migrate          # apply db/migrations/*.sql manually
bun run build            # production build
```

CI (`.github/workflows/ci.yml`) runs ESLint, a dependency audit, the type
check, a static-shell check (`next build`, no page fully dynamic, pages and layouts
never `async` or awaiting at the top), unit and integration tests and a merged coverage report as parallel jobs on
every PR. Biome runs in `.github/workflows/biome.yml`: it applies its fixes
(`biome check --write --unsafe`), commits them to the PR branch through the GitHub API
so the commit is signed and shows Verified, then re-runs both workflows on that commit.
Anything it can't fix, warnings included, fails the `Biome fixes` check.

## Error pipeline

Production errors go to Sentry; every hour, and 5 minutes after each Production deploy,
`.github/workflows/sentry-poll.yml` opens a GitHub
issue for each new one (labels `claude` and `bug`) and starts Claude Code (`.github/workflows/claude.yml`),
which opens a draft PR with the fix. Adding the `claude` label to any issue does the same. Setup and
testing: [docs/auto-fix-pipeline.md](docs/auto-fix-pipeline.md).

## Schema

`db/schema.sql` — `sightings`, `reports`, `ingested_posts`, `sighting_moves`, `scale_reports`, `scale_moves`, `ai_bot_rate_limits`, `push_subscriptions`, `push_deliveries`.

Schema changes go in `db/migrations/NNNN_name.sql` (safe to re-run) and are also
folded into `db/schema.sql`. They are applied automatically: the production build
on Vercel runs `scripts/migrate.mjs` before `next build`, which applies any file
not yet listed in the `schema_migrations` table. If a migration fails, the build
fails and the current deployment stays live. Preview and local builds skip it.

## License

Released into the public domain under [The Unlicense](LICENSE). Anyone is free to use, modify, or
redistribute this code for any purpose, completely at their own risk, with no warranty of any kind.
