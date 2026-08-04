# SafeSponsor AI Automated Outbound Pipeline

This repository hosts the 100% cloud-automated outbound cold outreach engine for [SafeSponsor AI](https://safe-sponsor-ai.vercel.app/).

## Required GitHub Actions Secrets
Configure these 4 secrets in **Settings ➔ Secrets and variables ➔ Actions**:

1. `GMAIL_USER`: The sender email address (e.g. `safesponsor.ai@gmail.com`).
2. `GMAIL_APP_PASS`: 16-character Google App Password (generated via Google Account ➔ Security ➔ App Passwords).
3. `GOOGLE_API_KEY`: API Key from Google Cloud Console with Custom Search API enabled.
4. `GOOGLE_CX`: Search Engine ID from Google Programmable Search Engine.

## Operational Features
- Targets active e-commerce brands on Shopify.
- Rotates between 3 dynamic templates featuring $10 Video / $25 Channel / $199 Pro pricing.
- Rate-limited to 40 emails per day with 2-minute delays to maintain Gmail sender health.
- Runs on GitHub Actions (Node.js 24) on autopilot daily at 10:00 AM UTC.
