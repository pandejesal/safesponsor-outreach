import axios from 'axios';
import nodemailer from 'nodemailer';

// Environment Variables
const GMAIL_USER = process.env.GMAIL_USER;
const GMAIL_APP_PASS = process.env.GMAIL_APP_PASS;
const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY;
const GOOGLE_CX = process.env.GOOGLE_CX;

// Rate Limits
const MAX_EMAILS_PER_DAY = 40;
const DELAY_BETWEEN_EMAILS_MS = 120000; // 2 minutes

// Validate Required Environment Variables
if (!GMAIL_USER || !GMAIL_APP_PASS || !GOOGLE_API_KEY || !GOOGLE_CX) {
  console.error('[FATAL] Missing required environment variables (GMAIL_USER, GMAIL_APP_PASS, GOOGLE_API_KEY, GOOGLE_CX). Exiting.');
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

// Fetch Brand Domains via Official Google Custom Search API
async function fetchBrandDomains(query) {
  try {
    const url = `https://www.googleapis.com/customsearch/v1?key=${GOOGLE_API_KEY}&cx=${GOOGLE_CX}&q=${encodeURIComponent(query)}`;
    const response = await axios.get(url);

    if (!response.data.items) return [];

    const domains = response.data.items
      .map(item => {
        try {
          const parsed = new URL(item.link);
          const hostname = parsed.hostname.replace(/^www\./, '');
          // Exclude search engine and social media domains
          if (['myshopify.com', 'shopify.com', 'google.com', 'instagram.com', 'facebook.com', 'youtube.com', 'tiktok.com', 'twitter.com', 'x.com', 'amazon.com', 'etsy.com', 'walmart.com', 'pinterest.com', 'linkedin.com'].includes(hostname)) {
            return null;
          }
          return hostname;
        } catch {
          return null;
        }
      })
      .filter(Boolean);

    return domains;
  } catch (error) {
    console.error(`[SEARCH ERROR] Query "${query}" failed:`, error.response?.data?.error?.message || error.message);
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
  for (const q of queries) {
    const found = await fetchBrandDomains(q);
    rawDomains.push(...found);
  }

  const uniqueDomains = [...new Set(rawDomains)].slice(0, MAX_EMAILS_PER_DAY);
  console.log(`[DISCOVERY] Collected ${uniqueDomains.length} unique brand domains for today's run.`);

  if (uniqueDomains.length === 0) {
    console.log('[INFO] No domains found today. Check GOOGLE_API_KEY and GOOGLE_CX settings.');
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
