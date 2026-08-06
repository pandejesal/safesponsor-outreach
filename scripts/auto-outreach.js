import fs from 'fs/promises';
import path from 'path';
import nodemailer from 'nodemailer';

// Environment Variables
const GMAIL_USER = process.env.GMAIL_USER;
const GMAIL_APP_PASS = process.env.GMAIL_APP_PASS;

// Rate Limits
const MAX_EMAILS_PER_DAY = 40;
const DELAY_BETWEEN_EMAILS_MS = 120000; // 2 minutes

// Paths
const BRANDS_CSV = path.join(process.cwd(), 'brands.csv');
const STATE_FILE = path.join(process.cwd(), '.outreach-state.json');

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
  (brand, domain) => ({
    subject: `Protect ${brand}'s creator sponsorship budget`,
    text: `Hi there,\n\nBefore spending your marketing budget on creator deals for ${brand}, do you know if their audience comments contain hidden toxicity or unflagged competitor conflicts?\n\nSafeSponsor AI turns any creator handle or video URL into an executive risk dossier in seconds.\n\nOur plans:\n• $10 for a Single Video Audit\n• $25 for a Full Channel Audit Dossier\n• $199/mo for Unlimited Pro Access\n\nAudit your next creator before spending a dollar: https://safe-sponsor-ai.vercel.app/\n\nBest,\nSafeSponsor AI Team\n\n---\nIf you'd prefer not to hear from us, just reply 'stop' and I will remove you immediately.`
  }),

  // Variation B: Competitor Conflict & Toxicity Focus
  (brand, domain) => ({
    subject: `Question about ${brand}'s influencer partnerships`,
    text: `Hey team,\n\nQuick question: How does ${brand} currently audit creator comment toxicity and check for prior competitor sponsorships before signing contracts?\n\nSafeSponsor AI parses transcripts, audits the last 50+ top comments, and generates contract-ready safeguards.\n\n• Video Audits starting at $10\n• Complete Channel Dossiers for $25\n• Unlimited Monthly Pro Plan for $199/mo\n\nGet your report here: https://safe-sponsor-ai.vercel.app/\n\nBest,\nSafeSponsor AI Team\n\n---\nReply STOP to opt out.`
  }),

  // Variation C: Executive Pitch
  (brand, domain) => ({
    subject: `${brand} + SafeSponsor AI`,
    text: `Hi,\n\nCame across ${brand} while analyzing top consumer brands running creator campaigns.\n\nA single bad sponsor deal or missed brand controversy can cost thousands in backlash. SafeSponsor AI gives you instant executive risk scoring and competitor conflict checks before you sign.\n\n• $10 Video Reports\n• $25 Channel Reports\n• $199 Unlimited Monthly Access\n\nRun your first dossier: https://safe-sponsor-ai.vercel.app/\n\nBest,\nSafeSponsor AI Team\n\n---\nReply STOP if you do not wish to be contacted again.`
  })
];

// Load brands from CSV: model as columns brand,domain,email (skip malformed rows)
async function loadBrands() {
  const content = await fs.readFile(BRANDS_CSV, 'utf8');
  const lines = content.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const brands = [];
  for (const line of lines.slice(1)) {
    const parts = line.split(',');
    if (parts.length < 3) continue;
    const brand = parts[0].trim();
    const domain = parts[1].trim();
    const email = parts[2].trim();
    if (!brand || !domain || !email) continue;
    brands.push({ brand, domain, email });
  }
  return brands;
}

async function loadState() {
  try {
    const content = await fs.readFile(STATE_FILE, 'utf8');
    const state = JSON.parse(content);
    return Array.isArray(state.sentEmails) ? state.sentEmails : [];
  } catch {
    return [];
  }
}

async function saveState(sentEmails) {
  try {
    await fs.writeFile(STATE_FILE, JSON.stringify({ sentEmails }, null, 2));
  } catch (err) {
    console.error('[WARN] Could not persist outreach state:', err.message);
  }
}

// Crude Fisher-Yates shuffle for unbiased daily rotation
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function run() {
  console.log('[START] Initiating SafeSponsor AI Outreach Pipeline (CSV-driven)...');

  const brands = await loadBrands();
  if (brands.length === 0) {
    console.error('[FATAL] No brands found in brands.csv. Exiting.');
    process.exit(1);
  }

  // Determine which brands have already been emailed (dedupe by email)
  const sentEmails = await loadState();
  const sentSet = new Set(sentEmails);
  const candidates = shuffle(brands.filter(b => !sentSet.has(b.email)));
  console.log(`[LOAD] ${brands.length} brands in CSV, ${sentSet.size} already emailed, ${candidates.length} remaining.`);

  if (candidates.length === 0) {
    console.log('[INFO] All brands have been emailed. Nothing to send today.');
    return;
  }

  const toSend = candidates.slice(0, MAX_EMAILS_PER_DAY);
  console.log(`[PLAN] Sending ${toSend.length} emails today.`);

  let sent = 0;
  for (const { brand, domain, email } of toSend) {
    const templateFn = EMAIL_VARIATIONS[sent % EMAIL_VARIATIONS.length];
    const emailContent = templateFn(brand, domain);

    try {
      await transporter.sendMail({
        from: `"SafeSponsor AI" <${GMAIL_USER}>`,
        to: email,
        subject: emailContent.subject,
        text: emailContent.text
      });

      sentEmails.push(email);
      sent++;
      console.log(`[SENT ${sent}/${toSend.length}] Email sent to ${email} (${brand})`);

      if (sent < toSend.length) {
        console.log(`[THROTTLE] Waiting ${DELAY_BETWEEN_EMAILS_MS / 1000} seconds before next send...`);
        await new Promise(resolve => setTimeout(resolve, DELAY_BETWEEN_EMAILS_MS));
      }
    } catch (err) {
      console.error(`[SEND ERROR] Failed to send to ${email} (${brand}):`, err.message);
    }
  }

  await saveState(sentEmails);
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