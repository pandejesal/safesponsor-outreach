# SafeSponsor AI Outbound Pipeline

Cloud-automated cold outreach engine for [SafeSponsor AI](https://safe-sponsor-ai.vercel.app/). Targets mid-tier DTC brands (roughly 100-500 staff) that actively run creator/influencer campaigns.

## How It Works

`brands.csv` holds prospects as `brand,domain,email`. Only rows with a filled-in `email` are ever sent to. **The `email` column must contain a real, verified contact address — never an invented one.** Rows left blank are skipped silently, so the file can double as a working list.

Each daily run:

1. Loads prospects, shuffles for unbiased rotation.
2. Skips suppressed emails (`suppressed.txt`) and anyone already contacted.
3. Sends at most **10/day during the 7-day warmup, 22/day after**, 3 minutes apart — protecting Gmail sender reputation.
4. Runs a **3-touch sequence**: initial email, follow-up on day 3, final follow-up on day 7. Never more than 3 touches.
5. Rotates 3 templates for the first touch; all reference the real pricing ($8 Single / $19 3-Pack / $19 Full Channel Dossier / $149/mo Unlimited Pro).
6. Every email carries an opt-out line; anyone replying "stop" is added to `suppressed.txt` and never emailed again.
7. Persists outreach state (`.outreach-state.json`) so sends are never repeated.

## Sender Setup (before first real run)

1. Use a dedicated Gmail account. **Do not send from your personal inbox.**
2. Warm it up: leave the GitHub Action enabled for the 7-day warmup period before expecting real volume.
3. Set `SENDER_NAME` (defaults to `Sarah from SafeSponsor AI`) if you want a different signature.

## Required GitHub Actions Secrets

Configure in **Settings → Secrets and variables → Actions**:

1. `GMAIL_USER` — sender Gmail address.
2. `GMAIL_APP_PASS` — 16-character Google App Password (Google Account → Security → App Passwords; requires 2FA on the account).

The workflow runs daily at 10:00 UTC and persists `.outreach-state.json` between runs via artifact. `suppressed.txt` stays tracked in the repo as the single source of truth.

## Compliance Rules (non-negotiable)

- Only contact brands you have a legitimate business reason to reach.
- Never buy lists, never scrape emails, never guess addresses.
- Verify each address before adding it (e.g. a reply test or a verification tool).
- Honor "stop" replies within 24h: add the address to `suppressed.txt` and commit.
- No re-engagement after 3 touches — the sequence is terminal by design.