import fs from 'fs/promises';
import path from 'path';
import nodemailer from 'nodemailer';

// Environment Variables
const GMAIL_USER = process.env.GMAIL_USER;
const GMAIL_APP_PASS = process.env.GMAIL_APP_PASS;
const SENDER_NAME = process.env.SENDER_NAME || 'Sarah from SafeSponsor AI';

// Rate Limits — warmup protects Gmail sender health.
// First WARMUP_DAYS: WARMUP_MAX/day. After: WARMED_MAX/day. 3 min between sends.
const WARMUP_DAYS = 7;
const WARMUP_MAX_EMAILS_PER_DAY = 10;
const WARMED_MAX_EMAILS_PER_DAY = 22;
const DELAY_BETWEEN_EMAILS_MS = 180000; // 3 minutes

// Follow-up cadence in days after each touch (touch 2 on day 3, touch 3 on day 7)
const FOLLOWUP1_DELAY_DAYS = 3;
const FOLLOWUP2_DELAY_DAYS = 4;

// Paths
const BRANDS_CSV = path.join(process.cwd(), 'brands.csv');
const STATE_FILE = path.join(process.cwd(), '.outreach-state.json');
const SUPPRESSED_FILE = path.join(process.cwd(), 'suppressed.txt');

const DAY_MS = 24 * 60 * 60 * 1000;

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

// Real product pricing (must match https://safe-sponsor-ai.vercel.app exactly):
// $8 Single Report · $19 3-Pack (save 21%) · $19 Full Channel Dossier · $149/mo Unlimited Pro
const SITE_URL = 'https://safe-sponsor-ai.vercel.app';

const PRICING_BLOCK = [
  '• $8 for a Single Report (one video audit)',
  '• $19 for 3 Reports (save 21%)',
  '• $19 for a Full Channel Dossier',
  '• $149/mo for Unlimited Pro',
].join('\n');

const footer = (brand) =>
  `\n\nBest,\n${SENDER_NAME}\nSafeSponsor AI\n${SITE_URL}\n\n---\nThis is a one-off business introduction for ${brand}. To stop hearing from me, reply 'stop' and I'll remove you immediately.`;

// Touch 1 — three rotating variations
const EMAIL_VARIATIONS = [
  // Variation A: Risk & Pricing Focus
  (brand) => ({
    subject: `Protect ${brand}'s creator sponsorship budget`,
    text: `Hi there,\n\nBefore spending your marketing budget on creator deals for ${brand}, do you know if their audience comments contain hidden toxicity or unflagged competitor conflicts?\n\nSafeSponsor AI turns any creator handle or video URL into an executive risk dossier in seconds — transcripts, comment sentiment, press history, and sponsor-conflict checks.\n\n${PRICING_BLOCK}\n\nAudit your next creator before spending a dollar: ${SITE_URL}\n${footer(brand)}`
  }),

  // Variation B: Competitor Conflict & Toxicity Focus
  (brand) => ({
    subject: `Question about ${brand}'s influencer partnerships`,
    text: `Hey team,\n\nQuick question: how does ${brand} currently audit creator comment toxicity and check for prior competitor sponsorships before signing contracts?\n\nSafeSponsor AI parses transcripts, audits the last 50+ top comments, and generates contract-ready safeguards.\n\n${PRICING_BLOCK}\n\nGet your first report here: ${SITE_URL}\n${footer(brand)}`
  }),

  // Variation C: Executive Pitch
  (brand) => ({
    subject: `${brand} + SafeSponsor AI`,
    text: `Hi,\n\nCame across ${brand} while analyzing top consumer brands running creator campaigns.\n\nA single bad sponsor deal or missed brand controversy can cost thousands in backlash. SafeSponsor AI gives you instant executive risk scoring and competitor conflict checks before you sign.\n\n${PRICING_BLOCK}\n\nRun your first dossier: ${SITE_URL}\n${footer(brand)}`
  })
];

// Touch 2 — day 3, value re-anchor
const FOLLOWUP1_TEMPLATE = (brand) => ({
  subject: `Re: ${brand} creator vetting`,
  text: `Hi,\n\nFollowing up on my note about vetting creators before ${brand} signs sponsorship deals.\n\nA full dossier takes about a minute to generate and covers: transcript analysis, comment toxicity, press history, scam risk, and competitor brand conflicts.\n\nStart with a single report for $8 — no subscription required: ${SITE_URL}\n${footer(brand)}`
});

// Touch 3 — day 7, final
const FOLLOWUP2_TEMPLATE = (brand) => ({
  subject: `One last note — ${brand} creator safety`,
  text: `Hi,\n\nOne last note in case this landed at a busy time. If ${brand} ever signs creator deals, SafeSponsor AI catches what manual review misses — hidden toxicity, scam history, competitor conflicts — before the contract, not after.\n\nSingle reports at $8, or a 3-pack for $19: ${SITE_URL}\n\nIf this isn't relevant, reply 'stop' and I won't write again.\n${footer(brand)}`
});

// Load brands from CSV: model as columns brand,domain,email (skip malformed rows).
// Empty email cells are INTENTIONAL — those prospects are not verified yet and are skipped
// until a real contact address is filled in. Never invent contact addresses.
async function loadBrands() {
  const content = await fs.readFile(BRANDS_CSV, 'utf8');
  const lines = content.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const brands = [];
  let skippedEmpty = 0;
  let skippedMalformed = 0;
  for (const line of lines.slice(1)) {
    const parts = line.split(',');
    if (parts.length < 3) { skippedMalformed++; continue; }
    const brand = parts[0].trim();
    const domain = parts[1].trim();
    const email = parts[2].trim();
    if (!brand || !domain) { skippedMalformed++; continue; }
    if (!email) { skippedEmpty++; continue; }
    brands.push({ brand, domain, email });
  }
  console.log(`[CSV] ${brands.length} verified prospects loaded, ${skippedEmpty} rows awaiting verified email, ${skippedMalformed} malformed rows skipped.`);
  return brands;
}

// Suppression list — one email per line in suppressed.txt. Emails that
// replied 'stop' / complained get added here manually and are never emailed again.
async function loadSuppressed() {
  try {
    const content = await fs.readFile(SUPPRESSED_FILE, 'utf8');
    return new Set(content.split(/\r?\n/).map(l => l.trim().toLowerCase()).filter(Boolean));
  } catch {
    return new Set();
  }
}

// State: { firstRunAt, sent: { [email]: { brand, domain, touchCount, lastTouchAt } } }
async function loadState() {
  try {
    const content = await fs.readFile(STATE_FILE, 'utf8');
    const state = JSON.parse(content);
    return {
      firstRunAt: typeof state.firstRunAt === 'number' ? state.firstRunAt : Date.now(),
      sent: state.sent && typeof state.sent === 'object' ? state.sent : {},
    };
  } catch {
    return { firstRunAt: Date.now(), sent: {} };
  }
}

async function saveState(state) {
  try {
    await fs.writeFile(STATE_FILE, JSON.stringify(state, null, 2));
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

// Touch 1 = first contact. Touch 2 after FOLLOWUP1_DELAY_DAYS. Touch 3 after FOLLOWUP2_DELAY_DAYS more.
// Never more than 3 touches. Suppressed emails never get touches.
function dueTouches(brands, state, suppressed) {
  const now = Date.now();
  const due = [];
  for (const { brand, domain, email } of brands) {
    if (suppressed.has(email.toLowerCase())) continue;
    const rec = state.sent[email];
    if (!rec) {
      due.push({ brand, domain, email, touchNumber: 1 });
    } else if (rec.touchCount === 1 && now - rec.lastTouchAt >= FOLLOWUP1_DELAY_DAYS * DAY_MS) {
      due.push({ brand, domain, email, touchNumber: 2 });
    } else if (rec.touchCount === 2 && now - rec.lastTouchAt >= FOLLOWUP2_DELAY_DAYS * DAY_MS) {
      due.push({ brand, domain, email, touchNumber: 3 });
    }
  }
  return due;
}

function buildMessage(touch, variationIndex) {
  if (touch.touchNumber === 1) return EMAIL_VARIATIONS[variationIndex % EMAIL_VARIATIONS.length](touch.brand);
  if (touch.touchNumber === 2) return FOLLOWUP1_TEMPLATE(touch.brand);
  return FOLLOWUP2_TEMPLATE(touch.brand);
}

async function run() {
  console.log('[START] Initiating SafeSponsor AI Outreach Pipeline (CSV-driven)...');

  const brands = await loadBrands();
  if (brands.length === 0) {
    console.error('[FATAL] No brands found in brands.csv. Exiting.');
    process.exit(1);
  }

  const state = await loadState();
  const suppressed = await loadSuppressed();
  const maxToday = daysSince(state) < WARMUP_DAYS ? WARMUP_MAX_EMAILS_PER_DAY : WARMED_MAX_EMAILS_PER_DAY;

  const due = shuffle(dueTouches(brands, state, suppressed));
  console.log(`[LOAD] ${brands.length} brands in CSV, ${Object.keys(state.sent).length} already contacted, ${suppressed.size} suppressed, ${due.length} touches due today.`);
  console.log(`[RATE] Day ${Math.floor(daysSince(state)) + 1}/${WARMUP_DAYS} warmup — sending up to ${maxToday} emails today.`);

  if (due.length === 0) {
    console.log('[INFO] No touches due today. Nothing to send.');
    return;
  }

  const toSend = due.slice(0, maxToday);
  console.log(`[PLAN] Sending ${toSend.length} emails today (${toSend.filter(t => t.touchNumber === 1).length} first-touch, ${toSend.filter(t => t.touchNumber > 1).length} follow-up).`);

  let sent = 0;
  for (const touch of toSend) {
    const emailContent = buildMessage(touch, sent);
    try {
      await transporter.sendMail({
        from: `"${SENDER_NAME}" <${GMAIL_USER}>`,
        to: touch.email,
        subject: emailContent.subject,
        text: emailContent.text
      });

      state.sent[touch.email] = {
        brand: touch.brand,
        domain: touch.domain,
        touchCount: touch.touchNumber,
        lastTouchAt: Date.now(),
      };
      sent++;
      console.log(`[SENT ${sent}/${toSend.length}] Touch ${touch.touchNumber} to ${touch.email} (${touch.brand})`);

      if (sent < toSend.length) {
        console.log(`[THROTTLE] Waiting ${DELAY_BETWEEN_EMAILS_MS / 1000} seconds before next send...`);
        await new Promise(resolve => setTimeout(resolve, DELAY_BETWEEN_EMAILS_MS));
      }
    } catch (err) {
      console.error(`[SEND ERROR] Failed to send to ${touch.email} (${touch.brand}):`, err.message);
    }
  }

  await saveState(state);
  console.log('[COMPLETE] Pipeline execution finished successfully.');
}

function daysSince(state) {
  return (Date.now() - state.firstRunAt) / DAY_MS;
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