# Auto-fix pipeline: setup guide

**What it does:** an error happens on www.abdotwatch.com → **Sentry** catches it →
every hour, and 5 minutes after each Production deploy, a **GitHub Action**
(`sentry-poll.yml`) asks Sentry for new
errors and opens a **GitHub issue** for each (label `bug`, assigned to
Pmacdon15, with the Sentry details) → **you** check it's a real error from the
app and add the `claude` label → that starts **Claude Code** → Claude opens a
**draft pull request** with the fix → **you** review and merge. The poll never
starts Claude itself, because the issue's text comes from error reports.
It works on Sentry's free plan. It's the same pipeline as pats-pretrips.

**In code:**

| File                                                                                                                            | What it does                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/sentry-poll.yml`, `scripts/sentry-poll.ts`                                                                   | Every hour, and 5 minutes after each Production deploy: opens an issue for each new production error in Sentry (last 24 hours, up to 5 a run); you add the `claude` label to start Claude on it. Skips errors that already have an issue. Then cleans up: resolves any still-unresolved Sentry issue whose GitHub issue is closed (needs `SENTRY_WRITE_TOKEN`; skips regressions seen after the close). |
| `.github/workflows/claude.yml`                                                                                                  | Starts when an issue gets the `claude` label, or when you comment `@claude` on an issue or PR. Claude's commits are signed.                                                                                                                                                                                                                                                                             |
| `.github/workflows/sentry-resolve.yml`                                                                                          | When Claude's PR (branch `claude/issue-<n>`) is merged, resolves the Sentry issue.                                                                                                                                                                                                                                                                                                                      |
| `src/instrumentation.ts`, `src/instrumentation-client.ts`, `src/lib/sentry.ts`, `src/app/error.tsx`, `src/app/global-error.tsx` | Sends errors to Sentry, from the server and the browser. Errors only, no personal data. Browser events go through `/monitoring`, so ad blockers don't drop them.                                                                                                                                                                                                                                        |
| `next.config.ts`                                                                                                                | Uploads source maps to Sentry during the Vercel build, so stack traces show real code.                                                                                                                                                                                                                                                                                                                  |
| `src/app/api/pipeline-test/route.ts`                                                                                            | Sends a fake error to Sentry, to test the whole pipeline (Step 4).                                                                                                                                                                                                                                                                                                                                      |

> Names the code expects:
> - Sentry organization **`pat-mac`**, project **`dotlocations`** (short IDs look like `DOTLOCATIONS-1A`)
> - GitHub label **`claude`**
> - GitHub secrets **`CLAUDE_CODE_OAUTH_TOKEN`**, **`SENTRY_READ_TOKEN`**, **`SENTRY_WRITE_TOKEN`**
> - Vercel variables **`NEXT_PUBLIC_SENTRY_DSN`**, **`SENTRY_AUTH_TOKEN`**

---

## Already done by Claude

- ✅ Sentry project `dotlocations` created in the PatMac org.
- ✅ `NEXT_PUBLIC_SENTRY_DSN` added to the Vercel project (Production and Preview).
- ✅ GitHub label `claude` created.

## Step 1: Merge this PR

The workflows only run from `main`, and Sentry only reports once it's deployed.

## Step 2: Sentry source maps (Vercel)

1. In Sentry (**https://pat-mac.sentry.io**) → **Settings** → **Developer Settings** →
   **Organization Tokens** → **Create New Token**, name `vercel-dotlocations`. Copy it
   (starts with `sntrys_`; shown once). The pats-pretrips one works too.
2. In Vercel → **dotlocations** → **Settings** → **Environment Variables**: add
   **`SENTRY_AUTH_TOKEN`** with that value, for **Production** and **Preview**, marked Sensitive.
3. Check **"Automatically expose System Environment Variables"** is on (Sentry tags
   errors _production_ or _preview_ from it).
4. **Redeploy** the latest Production deployment.

## Step 3: GitHub secrets and settings

On **https://github.com/Pmacdon15/dotlocations** → **Settings** → **Secrets and
variables** → **Actions** → **New repository secret**. The tokens from pats-pretrips
work here too (Sentry personal tokens cover the whole org):

| Secret                    | Value                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------ |
| `CLAUDE_CODE_OAUTH_TOKEN` | `claude setup-token` on your computer (starts `sk-ant-oat…`)                               |
| `SENTRY_READ_TOKEN`       | Sentry personal token, **Read** on Issue & Event, Project, Organization                    |
| `SENTRY_WRITE_TOKEN`      | Sentry personal token, **Read & Write** on Issue & Event, Read on Project and Organization |

Then:

1. **Settings** → **Actions** → **General** → **Workflow permissions**: tick
   **"Allow GitHub Actions to create and approve pull requests"** → **Save**.
2. **https://github.com/apps/claude** → **Configure** → add **dotlocations** to the
   selected repositories, so Claude's PRs run CI.

Without `SENTRY_READ_TOKEN` the poller logs that it skipped; without
`SENTRY_WRITE_TOKEN` Sentry just isn't updated. Neither fails a run.

## Step 4: Test the whole pipeline

Send a test error from production (it uses the same `CRON_SECRET` as the cron route):

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://www.abdotwatch.com/api/pipeline-test
```

Each call opens a new Sentry issue "Error: Pipeline test: sent at …". Then:

- **GitHub → Issues**, within an hour, or 5 minutes after a deploy (or **Actions** → **Sentry poll** → **Run
  workflow**): an issue labelled `bug`, assigned to you. Add the `claude` label to it.
- **GitHub → Actions**: a **Claude Code** run, once you add the label. It's a test error, so Claude opens no PR:
  it comments, closes the issue as _not planned_, and the Sentry issue is resolved.

| Stops at…                        | Check                                                                                                                                        |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Nothing in Sentry                | `NEXT_PUBLIC_SENTRY_DSN` is set for Production and you redeployed.                                                                           |
| Sentry issue but no GitHub issue | The **Sentry poll** run log: no `SENTRY_READ_TOKEN`, or HTTP 401/403 (token scopes). Only `production` errors count.                         |
| Issue but no Claude run          | Label must be exactly `claude`; workflows must be on `main`. A "non-human actor" error names a bot to add to `allowed_bots` in `claude.yml`. |
| Claude pushes but no PR          | The "Allow GitHub Actions to create … pull requests" setting, or the Claude app isn't on this repo.                                          |

## Day to day

- When an error happens: read the new issue, check it's a real error from the app, and add the
  `claude` label. Then wait for the draft PR, review it, merge it.
  Merging closes the issue and resolves the Sentry error (it reopens if the error comes back).
- Ask for changes with `@claude …` on the issue or PR (only you and collaborators can).
- Send any issue to Claude by adding the `claude` label.
- Pause the poller: **Actions** → **Sentry poll** → **⋯** → **Disable workflow**.
