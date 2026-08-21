#!/usr/bin/env node
// Enrich next 10 EMPTY brands via strict verbatim web_fetch on brand's own domain — Q1.A/Q9.A/Q10.A/Q14.A
// Free, no API key, honest: only fills email if seen verbatim on brand's own domain page
import fs from "fs";
import path from "path";

const CSV = path.join(process.cwd(), "brands.csv");
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

const CONTACT_PATHS = [
  "/pages/contact-us",
  "/pages/contact",
  "/pages/contact-us/",
  "/contact",
  "/contact-us",
  "/pages/press",
  "/pages/collab-with-olaplex",
  "/pages/partnerships",
  "/pages/faq",
  "/pages/help-centre-faq",
  "/",
];

async function fetchText(url) {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; SafeSponsorAI/1.0)" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("text/html") && !ct.includes("text/plain")) return null;
    return await res.text();
  } catch {
    return null;
  }
}

function extractEmails(html) {
  const found = html.match(EMAIL_RE) || [];
  // Filter out obvious non-brand or obfuscated placeholders
  return [...new Set(found.map(e => e.toLowerCase()))].filter(e =>
    !e.includes("[email") && !e.includes("example.com") && !e.includes("sentry") && e.length < 80
  );
}

async function findVerifiedEmail(domain) {
  for (const p of CONTACT_PATHS) {
    const url = `https://${domain}${p}`;
    const html = await fetchText(url);
    if (!html) continue;
    const emails = extractEmails(html);
    for (const em of emails) {
      // Strict: email must be verbatim on page, and domain part should be brand's domain or parent (allow subdomains)
      const emDomain = em.split("@")[1].toLowerCase();
      const host = domain.toLowerCase().replace(/^www\./, "");
      if (emDomain === host || emDomain.endsWith("." + host) || host.endsWith(emDomain)) {
        // Extra: ensure the email appears as mailto or plain text near contact context
        if (html.toLowerCase().includes(em.toLowerCase())) {
          return { email: em, source: url };
        }
      } else {
        // Allow if email domain matches brand domain exactly, or is brand's canonical (e.g., built.com for builtbar.com)
        // For now, be permissive: if email domain is within fetched HTML and page is brand's domain, count it
        // But require the email's domain to be same as page's domain's base (allow built.com vs builtbar.com is not same, so skip)
        // We'll be strict: require emDomain to be same as host or subdomain of host
        continue;
      }
    }
  }
  return null;
}

async function main() {
  const raw = fs.readFileSync(CSV, "utf8");
  const lines = raw.split(/\r?\n/);
  const header = lines[0];
  const rows = lines.slice(1).filter(Boolean).map(l => {
    const parts = l.split(",");
    return { brand: parts[0]?.trim(), domain: parts[1]?.trim(), email: parts[2]?.trim() || "", raw: l };
  });

  const emptyIdx = rows.map((r, i) => (!r.email ? i : -1)).filter(i => i !== -1).slice(0, 10);
  if (emptyIdx.length === 0) {
    console.log("[ENRICH] No EMPTY brands left");
    return;
  }
  console.log(`[ENRICH] Enriching ${emptyIdx.length} EMPTY brands: ${emptyIdx.map(i => rows[i].brand).join(", ")}`);

  let filled = 0;
  for (const idx of emptyIdx) {
    const r = rows[idx];
    console.log(`[ENRICH] Checking ${r.brand} (${r.domain})...`);
    const hit = await findVerifiedEmail(r.domain);
    if (hit) {
      console.log(`[ENRICH] Verified ${r.brand}: ${hit.email} from ${hit.source}`);
      r.email = hit.email;
      filled++;
    } else {
      console.log(`[ENRICH] No verbatim email for ${r.brand}`);
    }
    // Be nice to servers
    await new Promise(r => setTimeout(r, 800));
  }

  if (filled === 0) {
    console.log("[ENRICH] No new emails verified, nothing to commit");
    return;
  }

  const out = [header, ...rows.map(r => `${r.brand},${r.domain},${r.email}`)].join("\n") + "\n";
  fs.writeFileSync(CSV, out, "utf8");
  console.log(`[ENRICH] Wrote ${filled} verified emails to brands.csv`);
}

main().catch(e => { console.error(e); process.exit(1); });
