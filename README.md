# SafeSponsor AI Automated Outbound Pipeline

This repository hosts the 100% cloud-automated outbound cold outreach engine for [SafeSponsor AI](https://safe-sponsor-ai.vercel.app/).

## Required GitHub Actions Secrets
Configure these 2 secrets in **Settings ➔ Secrets and variables ➔ Actions**:

1. `GMAIL_USER`: The sender email address (e.g. `safesponsor.ai@gmail.com`).
2. `GMAIL_APP_PASS`: 16-character Google App Password (generated via Google Account ➔ Security ➔ App Passwords).

## Operational Features
- Targets active e-commerce brands on Shopify.
- Rotates between 3 dynamic templates featuring $10 Video / $25 Channel / $199 Pro pricing.
- Rate-limited to 40 emails per day with 2-minute delays to maintain Gmail sender health.
- Runs on GitHub Actions (Node.js 24) on autopilot daily at 10:00 AM UTC.

## Lead Discovery Approach
The pipeline utilizes a multi-provider, keyless discovery engine to find Shopify brands organically:
- **SearXNG**: Fetches decentralized, public meta-search results from active `normal` network instances dynamically.
- **Bing RSS**: Scrapes XML-formatted feeds using a specific market configuration.
- **DuckDuckGo**: Uses an HTML fallback scraper.

All discovered targets are strongly filtered to ensure they end in `.myshopify.com` while excluding non-store administrative subdomains (e.g. `admin`, `checkout`, `www`).
