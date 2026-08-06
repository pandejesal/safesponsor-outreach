import axios from 'axios';
import nodemailer from 'nodemailer';

// Environment Variables
const GMAIL_USER = process.env.GMAIL_USER;
const GMAIL_APP_PASS = process.env.GMAIL_APP_PASS;

// Rate Limits
const MAX_EMAILS_PER_DAY = 40;
const DELAY_BETWEEN_EMAILS_MS = 120000; // 2 minutes

// Validate Required Environment Variables
if (!GMAIL_USER || !GMAIL_APP_PASS) {
  console.error('[FATAL] Missing required environment variables (GMAIL_USER, GMAIL_APP_PASS). Exiting.');
  process.exit(1);
}

// Configure Nodemailer Transporter
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: { user: GMAIL_USER, pass: GMAIL_APP_PASS },
  connectionTimeout: 30000,
  socketTimeout: 60000,
});

// Global watchdog: force-exit if the pipeline ever hangs (network/DNS/SMTP stalls)
const WATCHDOG_MS = 110 * 60 * 1000; // 110 minutes (< workflow timeout of 120)
setTimeout(() => {
  console.error('[WATCHDOG] Pipeline exceeded time budget; force-exiting.');
  process.exit(1);
}, WATCHDOG_MS);
setInterval(() => console.log('[HEARTBEAT] Pipeline alive...'), 10 * 60 * 1000).unref();

// Email Variations (Reflecting Exact $10 / $25 / $199 Pricing & URL)
const EMAIL_VARIATIONS = [
  // Variation A: Risk & Pricing Focus
  (domain) => ({
    subject: `Protect ${domain}'s creator sponsorship budget`,
    text: `Hi there,\n\nBefore spending your marketing budget on creator deals for ${domain}, do you know if their audience comments contain hidden toxicity or unflagged competitor conflicts?\n\nSafeSponsor AI turns any creator handle or video URL into an executive risk dossier in seconds.\n\nOur plans:\n• $10 for a Single Video Audit\n• $25 for a Full Channel Audit Dossier\n• $199/mo for Unlimited Pro Access\n\nAudit your next creator before spending a dollar: https://safe-sponsor-ai.vercel.app/\n\nBest,\nSafeSponsor AI Team\n\n---\nIf you'd prefer not to hear from us, just reply 'stop' and I will remove you immediately.`
  }),

  // Variation B: Competitor Conflict & Toxicity Focus
  (domain) => ({
    subject: `Question about ${domain}'s influencer partnerships`,
    text: `Hey team,\n\nQuick question: How does ${domain} currently audit creator comment toxicity and check for prior competitor sponsorships before signing contracts?\n\nSafeSponsor AI parses transcripts, audits the last 50+ top comments, and generates contract-ready safeguards.\n\n• Video Audits starting at $10\n• Complete Channel Dossiers for $25\n• Unlimited Monthly Pro Plan for $199/mo\n\nGet your report here: https://safe-sponsor-ai.vercel.app/\n\nBest,\nSafeSponsor AI Team\n\n---\nReply 'stop' to opt out.`
  }),

  // Variation C: Executive Pitch
  (domain) => ({
    subject: `${domain} + SafeSponsor AI`,
    text: `Hi,\n\nCame across ${domain} while analyzing top e-commerce brands running creator campaigns.\n\nA single bad sponsor deal or missed brand controversy can cost thousands in backlash. SafeSponsor AI gives you instant executive risk scoring and competitor conflict checks before you sign.\n\n• $10 Video Reports\n• $25 Channel Reports\n• $199 Unlimited Monthly Access\n\nRun your first dossier: https://safe-sponsor-ai.vercel.app/\n\nBest,\nSafeSponsor AI Team\n\n---\nReply 'stop' if you do not wish to be contacted again.`
  })
];

// Domains to exclude (search engine / social media / marketplace platforms)
const EXCLUDED_DOMAINS = ['shopify.com', 'google.com', 'instagram.com', 'facebook.com', 'youtube.com', 'tiktok.com', 'twitter.com', 'x.com', 'amazon.com', 'etsy.com', 'walmart.com', 'pinterest.com', 'linkedin.com', 'bing.com', 'duckduckgo.com'];

// Shopify platform subdomains that are not customer stores
const NON_STORE_SUBDOMAINS = ['admin', 'apps', 'help', 'support', 'accounts', 'checkout', 'shop', 'www'];

// The pipeline targets Shopify brand stores only — every query is site:myshopify.com.
// Bing sometimes ignores the site: operator, so we hard-filter to .myshopify.com stores.
function extractHostnames(links) {
  const domains = links
    .map(link => {
      try {
        const parsed = new URL(link);
        const hostname = parsed.hostname.replace(/^www\./, '').toLowerCase();
        if (EXCLUDED_DOMAINS.includes(hostname)) return null;
        if (!hostname.endsWith('.myshopify.com')) return null;
        const sub = hostname.slice(0, -'.myshopify.com'.length);
        if (NON_STORE_SUBDOMAINS.includes(sub)) return null;
        return hostname;
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  return [...new Set(domains)];
}

// Fetch Brand Domains via Bing RSS (primary) — free, honors site: operator, works from datacenter IPs
async function fetchBrandDomains(query) {
  try {
    const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss`;
    const response = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36',
        'Cookie': 'SRCHHPGUSR=SRCHLANG=en; _EDGE_S=mkt=en-us',
        'Accept-Language': 'en-US,en;q=0.9'
      },
      timeout: 20000,
      signal: AbortSignal.timeout(20000)
    });

    const xml = response.data;
    if (!xml) return [];

    // Bing RSS returns <item><title>...</title><link>...</link></item> blocks
    const items = [...xml.matchAll(/<item>[\s\S]*?<link>(https?:\/\/[^<]+)<\/link>/g)]
      .map(m => m[1])
      .filter(link => link.includes('bing.com') === false);

    const bingDomains = extractHostnames(items);
    if (bingDomains.length > 0) {
      console.log(`[BING] Query "${query}" found ${bingDomains.length} domains.`);
      return bingDomains;
    }

    // Fallback: DuckDuckGo HTML scrape
    console.log(`[FALLBACK] Bing returned nothing for "${query}", trying DuckDuckGo.`);
    return await fetchBrandDomainsDuckDuckGo(query);
  } catch (error) {
    console.error(`[SEARCH ERROR] Query "${query}" failed:`, error.message);
    return [];
  }
}

// DuckDuckGo HTML fallback
async function fetchBrandDomainsDuckDuckGo(query) {
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}&kl=us-en`;
    const response = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36'
      },
      timeout: 20000,
      signal: AbortSignal.timeout(20000)
    });

    const html = response.data;
    if (!html) return [];

    // If DDG served a bot-challenge page, it contains no real results
    if (html.includes('anomaly') || !html.includes('uddg=')) {
      console.log('[WARN] DuckDuckGo served a bot-challenge page; skipping.');
      return [];
    }

    const regex = /href="\/\/duckduckgo\.com\/l\/\?uddg=([^&"]+)/g;
    let match;
    const rawLinks = [];
    while ((match = regex.exec(html)) !== null) {
      try {
        rawLinks.push(decodeURIComponent(match[1]));
      } catch {
        // ignore decode errors
      }
    }

    return extractHostnames(rawLinks);
  } catch (error) {
    console.error(`[DDG ERROR] Query "${query}" failed:`, error.message);
    return [];
  }
}

// Main Workflow Engine
async function run() {
  console.log('[START] Initiating SafeSponsor AI Automated Outreach Pipeline...');

  const queries = [
    'site:myshopify.com "influencer"',
    'site:myshopify.com "brand ambassador"',
    'site:myshopify.com "sponsored by"',
    'site:myshopify.com "collab"'
  ];

  let rawDomains = [];
  for (let i = 0; i < queries.length; i++) {
    const q = queries[i];
    const found = await fetchBrandDomains(q);
    rawDomains.push(...found);

    // Small delay between queries to avoid getting blocked
    if (i < queries.length - 1) {
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }

  const uniqueDomains = [...new Set(rawDomains)].slice(0, MAX_EMAILS_PER_DAY);
  console.log(`[DISCOVERY] Collected ${uniqueDomains.length} unique brand domains for today's run.`);

  if (uniqueDomains.length === 0) {
    console.log('[INFO] No domains found today.');
    return;
  }

  let index = 0;

  for (const domain of uniqueDomains) {
    const targetEmail = `marketing@${domain}`;
    const templateFn = EMAIL_VARIATIONS[index % EMAIL_VARIATIONS.length];
    const emailContent = templateFn(domain);
    index++;

    try {
      await transporter.sendMail({
        from: `"SafeSponsor AI" <${GMAIL_USER}>`,
        to: targetEmail,
        subject: emailContent.subject,
        text: emailContent.text
      });

      console.log(`[SENT ${index}/${uniqueDomains.length}] Email sent to ${targetEmail}`);

      if (index < uniqueDomains.length) {
        console.log(`[THROTTLE] Waiting ${DELAY_BETWEEN_EMAILS_MS / 1000} seconds before next send...`);
        await new Promise(resolve => setTimeout(resolve, DELAY_BETWEEN_EMAILS_MS));
      }
    } catch (err) {
      console.error(`[SEND ERROR] Failed to send to ${targetEmail}:`, err.message);
    }
  }

  console.log('[COMPLETE] Pipeline execution finished successfully.');
}

run()
  .catch((err) => {
    console.error('[UNHANDLED ERROR]', err);
    process.exit(1);
  })
  .finally(() => {
    // Force exact exit so lingering SMTP/HTTP sockets don't keep the process alive
    setTimeout(() => process.exit(0), 500).unref();
    transporter.close();
  });
