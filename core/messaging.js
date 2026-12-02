/**
 * Approved-messaging lookup by product, persona and industry.
 *
 * The messaging data is read fresh on every call (see server/connectors), so
 * edits to the source take effect immediately. Matching is forgiving:
 * "PMs", "product manager" and "Product Manager" all find product-manager.
 *
 * Runs in Node and the browser.
 */
import { keyify } from './text.js';

const ALIASES = {
  pm: 'product-manager', pms: 'product-manager', product: 'product-manager',
  marketing: 'marketer', growth: 'marketer', cmo: 'executive', ceo: 'executive', cpo: 'executive', vp: 'executive',
  data: 'data-leader', analytics: 'analytics', analyst: 'data-leader',
  fintech: 'financial-services', banking: 'financial-services', finance: 'financial-services', insurance: 'financial-services',
  retail: 'retail-ecommerce', ecommerce: 'retail-ecommerce', 'e-commerce': 'retail-ecommerce',
  media: 'media-entertainment', streaming: 'media-entertainment', gaming: 'media-entertainment',
  saas: 'b2b-saas', b2b: 'b2b-saas', software: 'b2b-saas',
  replay: 'session-replay', guides: 'guides-and-surveys', surveys: 'guides-and-surveys', agents: 'ai-agents', ai: 'ai-agents',
};

/** Find the best key in a section for a free-text query. */
export function matchKey(section, query) {
  if (!query || !section) return null;
  const keys = Object.keys(section);
  const q = keyify(query);
  if (section[q]) return q;
  if (ALIASES[q] && section[ALIASES[q]]) return ALIASES[q];
  const byName = keys.find((k) => keyify(section[k].name) === q);
  if (byName) return byName;
  const partial = keys.find((k) => k.includes(q) || q.includes(k) || keyify(section[k].name).includes(q));
  if (partial) return partial;
  const firstWord = q.split('-')[0];
  if (ALIASES[firstWord] && section[ALIASES[firstWord]]) return ALIASES[firstWord];
  return null;
}

/**
 * @returns {{ company, product, persona, industry, unmatched: string[], available, meta }}
 */
export function lookupMessaging(messaging, { product, persona, industry } = {}) {
  const pick = (section, query, label) => {
    const key = matchKey(messaging[section], query);
    return { key, value: key ? { id: key, ...messaging[section][key] } : null, missed: query && !key ? `${label} "${query}"` : null };
  };
  const p = pick('products', product, 'product');
  const pe = pick('personas', persona, 'persona');
  const ind = pick('industries', industry, 'industry');

  return {
    company: messaging.company,
    product: p.value,
    persona: pe.value,
    industry: ind.value,
    unmatched: [p.missed, pe.missed, ind.missed].filter(Boolean),
    available: {
      products: Object.keys(messaging.products ?? {}),
      personas: Object.keys(messaging.personas ?? {}),
      industries: Object.keys(messaging.industries ?? {}),
    },
    meta: { status: messaging.$status, lastUpdated: messaging.lastUpdated, source: messaging.source },
  };
}

/** Every approved proof point across products, for stat slots. */
export function allProofPoints(messaging) {
  return Object.entries(messaging.products ?? {}).flatMap(([id, product]) =>
    (product.proofPoints ?? []).map((point) => ({ product: id, ...point })));
}
