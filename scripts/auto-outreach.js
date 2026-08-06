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
});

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

// Known non-store Shopify subdomains to exclude
const EXCLUDED_SUBDOMAINS = ['admin', 'apps', 'help', 'support', 'accounts', 'checkout', 'shop', 'www'];

// Utility for retry backoff
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function withRetry(fn, retries = 2, backoffMs = 2000) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt === retries) throw err;
      await delay(backoffMs * attempt);
    }
  }
}

function extractShopifyDomains(text) {
  if (!text) return [];

  // Find all matches for *.myshopify.com
  const matches = [...text.matchAll(/([a-zA-Z0-9-.-]+)\.myshopify\.com/gi)];

  const domains = matches
    .map(match => {
      let fullMatch = match[0].toLowerCase();

      // Ensure we clean up any leading dots or garbage if the regex captured too much
      fullMatch = fullMatch.replace(/^[^a-z0-9]+/, '');

      // Strip 'www.' if present
      if (fullMatch.startsWith('www.')) {
        fullMatch = fullMatch.slice(4);
      }

      // Get the subdomain part
      const parts = fullMatch.split('.');
      if (parts.length >= 3) {
        // e.g. for brand.myshopify.com, parts is ['brand', 'myshopify', 'com']
        const subdomain = parts[parts.length - 3];
        if (EXCLUDED_SUBDOMAINS.includes(subdomain)) {
          return null;
        }
      } else {
        // It's just myshopify.com or .myshopify.com
        return null;
      }

      return fullMatch;
    })
    .filter(Boolean);

  return [...new Set(domains)];
}

// Fetch Brand Domains via Bing RSS — free, honors site: operator, works from datacenter IPs
async function searchBingRSS(query) {
  try {
    const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss`;
    const response = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36',
        'Cookie': 'SRCHHPGUSR=SRCHLANG=en; _EDGE_S=mkt=en-us',
        'Accept-Language': 'en-US,en;q=0.9'
      },
      timeout: 10000
    });

    const xml = response.data;
    if (!xml) return [];

    const domains = extractShopifyDomains(xml);
    return domains;
  } catch (error) {
    console.error(`[BING ERROR] Query "${query}" failed:`, error.message);
    return [];
  }
}

// DuckDuckGo HTML scrape
async function searchDuckDuckGo(query) {
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}&kl=us-en`;
    const response = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36'
      },
      timeout: 10000
    });

    const html = response.data;
    if (!html) return [];

    // If DDG served a bot-challenge page, it contains no real results
    if (html.includes('anomaly') || !html.includes('uddg=')) {
      console.log('[WARN] DuckDuckGo served a bot-challenge page; skipping.');
      return [];
    }

    const domains = extractShopifyDomains(html);
    return domains;
  } catch (error) {
    console.error(`[DDG ERROR] Query "${query}" failed:`, error.message);
    return [];
  }
}

// SearXNG Instance Pool Search (Free, Keyless, Resilient)
async function searchSearXNG(query) {
  try {
    const res = await axios.get("https://searx.space/data/instances.json", { timeout: 10000 });
    const instances = res.data.instances;

    // Select instances configured as normal networks to avoid blocked darknets etc.
    const validUrls = Object.keys(instances).filter(url =>
        instances[url].network_type === 'normal'
    );

    if (validUrls.length === 0) return [];

    // Randomize to spread the load across the public network
    validUrls.sort(() => Math.random() - 0.5);

    let allDomains = [];
    let successCount = 0;

    // Attempt up to 3 instances for robust aggregation
    for (const url of validUrls) {
      if (successCount >= 3) break;

      try {
        const searchUrl = `${url}search?q=${encodeURIComponent(query)}&format=json`;
        const sRes = await axios.get(searchUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36' },
          timeout: 4000
        });

        if (sRes.data && sRes.data.results) {
           const textBlob = JSON.stringify(sRes.data.results);
           const domains = extractShopifyDomains(textBlob);
           allDomains.push(...domains);
           successCount++;
        }
      } catch(e) {
        // Quiet fail for single instances; this is normal in decentralized networks
      }
    }

    return [...new Set(allDomains)];
  } catch (error) {
    console.error(`[SEARXNG ERROR] Instance pool fetch failed:`, error.message);
    return [];
  }
}

async function multiProviderSearch(query) {
  console.log(`[SEARCH] Querying multi-provider pipeline for: "${query}"`);

  const allDomains = [];

  // Source 1: SearXNG
  const searxngDomains = await withRetry(() => searchSearXNG(query), 2, 2000);
  console.log(`  -> [SEARXNG] returned ${searxngDomains?.length || 0} domains`);
  if (searxngDomains) allDomains.push(...searxngDomains);

  // Source 2: Bing RSS
  const bingDomains = await withRetry(() => searchBingRSS(query), 2, 2000);
  console.log(`  -> [BING RSS] returned ${bingDomains?.length || 0} domains`);
  if (bingDomains) allDomains.push(...bingDomains);

  // Source 3: DuckDuckGo HTML
  const ddgDomains = await withRetry(() => searchDuckDuckGo(query), 2, 2000);
  console.log(`  -> [DUCKDUCKGO] returned ${ddgDomains?.length || 0} domains`);
  if (ddgDomains) allDomains.push(...ddgDomains);

  const unique = [...new Set(allDomains)];
  console.log(`  -> [AGGREGATE] Total unique domains for query: ${unique.length}`);
  return unique;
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
    const found = await multiProviderSearch(q);
    rawDomains.push(...found);

    // Small delay between queries to avoid getting blocked
    if (i < queries.length - 1) {
      await delay(2000);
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

run().catch((err) => {
  console.error('[UNHANDLED ERROR]', err);
  process.exit(1);
});
