import axios from 'axios';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36';
const COOKIE = 'SRCHHPGUSR=SRCHLANG=en; _EDGE_S=mkt=en-us';
const EXCLUDED_DOMAINS = ['shopify.com', 'google.com', 'instagram.com', 'facebook.com', 'youtube.com', 'tiktok.com', 'twitter.com', 'x.com', 'amazon.com', 'etsy.com', 'walmart.com', 'pinterest.com', 'linkedin.com', 'bing.com', 'duckduckgo.com'];
const NON_STORE_SUBDOMAINS = ['admin', 'apps', 'help', 'support', 'accounts', 'checkout', 'shop', 'www'];
function extractHostnames(links) {
  const domains = links.map(link => {
    try {
      const parsed = new URL(link);
      const hostname = parsed.hostname.replace(/^www\./, '').toLowerCase();
      if (EXCLUDED_DOMAINS.includes(hostname)) return null;
      if (!hostname.endsWith('.myshopify.com')) return null;
      const sub = hostname.slice(0, -'.myshopify.com'.length);
      if (NON_STORE_SUBDOMAINS.includes(sub)) return null;
      return hostname;
    } catch { return null; }
  }).filter(Boolean);
  return [...new Set(domains)];
}
const queries = ['site:myshopify.com "brand ambassador"', 'site:myshopify.com "sponsored by"', 'site:myshopify.com "collab"'];
for (const q of queries) {
  const r = await axios.get(`https://www.bing.com/search?q=${encodeURIComponent(q)}&format=rss`, { headers: { 'User-Agent': UA, 'Cookie': 'SRCHHPGUSR=SRCHLANG=en; _EDGE_S=mkt=en-us', 'Accept-Language': 'en-US,en;q=0.9' }, timeout: 20000 });
  const raw = [...r.data.matchAll(/<item>[\s\S]*?<link>(https?:\/\/[^<]+)<\/link>/g)].map(m => m[1]).filter(x => !x.includes('bing.com'));
  const filtered = extractHostnames([...new Set(raw)]);
  console.log(`RAW: ${q}\n  raw links: ${raw.slice(0,6).join(', ')}\n  FILTERED -> ${filtered.length}: ${filtered.join(', ')}`);
}