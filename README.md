# SafeSponsor AI Automated Outbound Pipeline

This repository hosts the 100% cloud-automated outbound cold outreach engine for [SafeSponsor AI](https://safe-sponsor-ai.vercel.app/).

## How It Works

The pipeline reads a curated list of consumer brands from **`brands.csv`** (columns: `brand,domain,email`) and sends personalized outbound emails to each brand's marketing contact. Brands that sponsor creators / run influencer campaigns are the target audience (e.g. Nike, Lululemon, Glossier, Peloton, Dyson, etc.).

Each daily run:
1. Loads all branded prospects from `brands.csv`.
2. Shuffles the list for fresh daily ordering.
3. Skips brands that have already been emailed (tracked in a persisted state file).
4. Sends up to **40 emails/day**, rotating between 3 templates with $10 / $25 / $199 pricing and a compliance opt-out footer.
5. Throttles 2 minutes between sends to protect Gmail sender health.
6. Records which emails were sent so they are **not repeated** on later runs.

To add or remove prospects, simply edit `brands.csv`.

## Required GitHub Actions Secrets
Configure these 2 secrets in **Settings ➔ Secrets and variables ➔ Actions**:

1. `GMAIL_USER`: The sender email address (e.g. `safesponsor.ai@gmail.com`).
2. `GMAIL_APP_PASS`: 16-character Google App Password (generated via Google Account ➔ Security ➔ App Passwords).

## Operational Features
- CSV-driven prospect list (easy to edit / add brands).
- Randomized rotation + dedup so brands are emailed once.
- Rate-limited to 40 emails per day with 2-minute delays.
- Safety timeouts, watchdog, and forced process exit to prevent hung jobs.
- Runs on GitHub Actions (Node.js 24) daily at 10:00 AM UTC; outreach state persisted via artifacts.
- Fully free — no third-party email API or search engine billing required.