import axios from 'axios';
import * as cheerio from 'cheerio';
import nodemailer from 'nodemailer';

const GMAIL_USER = process.env.GMAIL_USER;
const GMAIL_APP_PASS = process.env.GMAIL_APP_PASS;

// Scaled up to 40 emails/day (= 1,200+ brands per month)
const MAX_EMAILS_PER_DAY = 40;

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: { user: GMAIL_USER, pass: GMAIL_APP_PASS },
});

// Rotating Email Templates
const EMAIL_VARIATIONS = [
  (domain) => ({
    subject: `Quick brand safety check for ${domain}`,
    text: `Hi there,\n\nI noticed ${domain} is active in creator and influencer marketing.\n\nWe built SafeSponsor AI (https://safesponsor.ai) to help e-commerce brands score creator risk, audit comment toxicity, and detect competitor conflicts before spending deal budget.\n\nWould you like a free brand safety risk report on your current creator roster?\n\nBest,\nSafeSponsor Team\n\n---\nIf you'd prefer not to hear from us, just reply 'stop' and I will remove you immediately.`
  }),
  (domain) => ({
    subject: `Question about ${domain}'s creator partnerships`,
    text: `Hey team,\n\nQuick question: How does ${domain} currently audit creator backlash and competitor sponsor history before signing contract terms?\n\nSafeSponsor AI (https://safesponsor.ai) automates this in seconds—parsing video transcripts and comment toxicity to safeguard your brand.\n\nHappy to run a free sample risk dossier if you're interested!\n\nBest,\nSafeSponsor Team\n\n---\nIf you'd prefer not to receive these, reply 'stop' to opt out.`
  }),
  (domain) => ({
    subject: `${domain} + SafeSponsor AI`,
    text: `Hi,\n\nCame across ${domain} while looking at top e-commerce brands doing creator collabs.\n\nWe created SafeSponsor AI (https://safesponsor.ai) to give brands instant risk dossiers and contract safeguards on creators before sending sponsorship dollars.\n\nOpen to taking a quick look at a free report?\n\nBest,\nSafeSponsor Team\n\n---\nReply 'stop' if you do not wish to be contacted again.`
  })
];

// Multi-keyword DuckDuckGo scraper
async function fetchBrandDomains(query) {
  try {
    const response = await axios.post(
      'https://html.duckduckgo.com/html/',
      `q=${encodeURIComponent(query)}`,
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
        }
      }
    );

    const $ = cheerio.load(response.data);
    const domains = [];

    $('.result__url').each((_, el) => {
      const text = $(el).text().trim();
      if (text) {
        try {
          const domain = text.replace(/^(https?:\/\/)?(www\.)?/, '').split('/')[0];
          if (domain && !domain.includes('duckduckgo') && domain.includes('.')) {
            domains.push(domain);
          }
        } catch {}
      }
    });

    return domains;
  } catch (error) {
    console.error(`Error searching "${query}":`, error.message);
    return [];
  }
}

async function run() {
  console.log('Starting high-volume automated outreach...');

  // Multiple search queries to collect 40+ unique brands per day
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

  // Remove duplicates and slice to max 40 per day
  const uniqueDomains = [...new Set(rawDomains)].slice(0, MAX_EMAILS_PER_DAY);
  console.log(`Collected ${uniqueDomains.length} unique brand domains for today's run.`);

  let index = 0;

  for (const domain of uniqueDomains) {
    const targetEmail = `marketing@${domain}`;
    const getTemplate = EMAIL_VARIATIONS[index % EMAIL_VARIATIONS.length];
    const emailContent = getTemplate(domain);
    index++;

    try {
      await transporter.sendMail({
        from: `"SafeSponsor AI" <${GMAIL_USER}>`,
        to: targetEmail,
        subject: emailContent.subject,
        text: emailContent.text
      });

      console.log(`[SENT ${index}/${uniqueDomains.length}] Email sent to ${targetEmail}`);
      
      // 2-minute delay between emails (120,000ms)
      console.log('Waiting 2 minutes before next send...');
      await new Promise(resolve => setTimeout(resolve, 120000));

    } catch (err) {
      console.error(`Error sending to ${targetEmail}:`, err.message);
    }
  }

  console.log('Outreach batch finished successfully!');
}

run();
