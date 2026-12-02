/**
 * Logo lookup: tries to find a company's logo on its own website.
 *
 * Order: an <img> whose class/id/alt/src mentions "logo" (SVG preferred),
 * then an SVG favicon, then the apple-touch-icon. Only the company's own site
 * is contacted. No third-party logo services.
 * If nothing usable turns up, the template falls back to a text wordmark,
 * and the user can drop the real logo onto the slot in the preview.
 */

const UA = 'BrandBrain/0.1 (logo lookup)';

function normalizeDomain(input) {
  const host = String(input ?? '').trim().toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '');
  // Public hostnames only: no IPs, no localhost, no internal names.
  if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(host)) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.endsWith('.local') || host.endsWith('.internal')) return null;
  return host;
}

async function fetchWithLimit(url, { timeoutMs, maxBytes, accept }) {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept }, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${res.status} from ${url}`);
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared && declared > maxBytes) throw new Error(`too large (${declared} bytes)`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > maxBytes) throw new Error(`too large (${bytes.length} bytes)`);
  return { res, bytes, finalUrl: res.url || url };
}

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? (m[2] ?? m[3] ?? m[4] ?? '') : '';
}

function candidates(html, base) {
  const found = [];
  const add = (href, score) => {
    if (!href || href.startsWith('data:')) return;
    try { found.push({ url: new URL(href, base).href, score }); } catch { /* bad URL */ }
  };
  for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
    const src = attr(tag, 'src') || attr(tag, 'data-src');
    const hint = `${attr(tag, 'class')} ${attr(tag, 'id')} ${attr(tag, 'alt')} ${src}`.toLowerCase();
    if (hint.includes('logo')) add(src, src.toLowerCase().includes('.svg') ? 10 : 7);
  }
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = attr(tag, 'rel').toLowerCase();
    const href = attr(tag, 'href');
    if (rel.includes('icon') && (attr(tag, 'type').includes('svg') || href.toLowerCase().endsWith('.svg'))) add(href, 5);
    if (rel.includes('apple-touch-icon')) add(href, 4);
  }
  // Highest score first, no duplicates.
  return found.sort((a, b) => b.score - a.score).filter((c, i, all) => all.findIndex((x) => x.url === c.url) === i).slice(0, 5);
}

/**
 * @returns {Promise<{ src: string, alt: string, from: string } | { error: string }>}
 */
export async function fetchLogo(domainInput, { timeoutMs = 6000, maxBytes = 600000, name = '' } = {}) {
  const domain = normalizeDomain(domainInput);
  if (!domain) return { error: `"${domainInput}" doesn't look like a public website domain.` };
  let page;
  try {
    page = await fetchWithLimit(`https://${domain}/`, { timeoutMs, maxBytes: 2_000_000, accept: 'text/html' });
  } catch (error) {
    return { error: `couldn't load https://${domain}/ (${error.message})` };
  }
  const list = candidates(page.bytes.toString('utf8'), page.finalUrl);
  for (const candidate of list) {
    try {
      const { res, bytes } = await fetchWithLimit(candidate.url, { timeoutMs, maxBytes, accept: 'image/*' });
      const type = (res.headers.get('content-type') ?? '').split(';')[0].trim();
      if (!type.startsWith('image/') || bytes.length < 200) continue;
      return { src: `data:${type};base64,${bytes.toString('base64')}`, alt: `${name || domain} logo`, from: candidate.url };
    } catch {
      // Try the next candidate.
    }
  }
  return { error: `no usable logo image found on https://${domain}/` };
}
