/**
 * Composer: turns a request plus pasted context into first drafts.
 *
 * STAND-IN FOR THE MODEL. The static hub has no AI behind it, so this file
 * does, with plain rules, what Claude or ChatGPT does through the MCP server:
 *
 *   1. read()     the request and notes: format, product, audience, account,
 *                 quotes, numbers, event details, explicit "Headline: …" lines
 *   2. compose()  write every slot from APPROVED messaging (messaging.json)
 *                 plus the user's own words, never from thin air, and note
 *                 where each part came from
 *   3. questions  list what's missing or risky instead of inventing it
 *   4. refine()   apply a follow-up ("shorter", "for their CFO", "dark")
 *
 * The same validate → check → gates pipeline then scores every draft.
 * Swap point: a deployment with a model behind it (the MCP server, or an
 * endpoint on AWS, GCP or Azure) returns the same shape from compose().
 *
 * Browser only (it imports nothing from Node), but keep it DOM-free.
 */
import { allProofPoints, lookupMessaging } from '../core/messaging.js';
import { sentences, truncateAtWord } from '../core/text.js';

// ---------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------
export const FORMATS = [
  { id: 'one-pager', template: 'one-pager', tab: 'one-pager', label: 'One-pager', icon: 'doc', words: /\b(one[- ]?pagers?|leave[- ]?behinds?|follow[- ]?up|account brief)\b/i },
  { id: 'deck', template: 'deck', tab: 'deck', label: 'Deck', icon: 'deck', words: /\b(decks?|slides?|presentation|pitch|qbr)\b/i },
  { id: 'social', template: 'social-card', tab: 'social', label: 'Social card', icon: 'image', words: /\b(social|linkedin|posts?|tweets?|instagram)\b/i },
  { id: 'ads', template: 'ad-set', tab: 'ads', label: 'Ad set', icon: 'megaphone', words: /\b(ads?|ad set|banners?|display|retargeting|paid)\b/i },
  { id: 'flyer', template: 'flyer', tab: 'templates', label: 'Flyer', icon: 'layout', words: /\b(flyers?|posters?|print|handouts?)\b/i },
  { id: 'web', template: 'web-page', tab: 'web', label: 'Web page', icon: 'globe', words: /\b(landing pages?|web ?pages?|microsite|website)\b/i },
];
const KIT = /\b(kit|campaign|launch pack|every format|all formats)\b/i;
const KIT_FORMATS = ['social', 'ads', 'web'];

const PRODUCTS = {
  'session-replay': /\bsession replays?\b|\breplays?\b/gi,
  experiment: /\bexperiment(s|ation)?\b|\ba\/b tests?\b|\bfeature flags?\b/gi,
  'guides-and-surveys': /\bguides?\b|\bsurveys?\b|\bin-app messages?\b/gi,
  'ai-agents': /\bagents?\b|\bagentic\b/gi,
  analytics: /\banalytics\b|\bfunnels?\b|\bretention\b|\bdashboards?\b|\bdrop[- ]?offs?\b/gi,
};
const PERSONAS = {
  executive: /\b(cfo|ceo|cpo|cto|cmo|cro|vp|svp|execs?|executives?|leadership|board|c-suite)\b/gi,
  'data-leader': /\b(data teams?|data leaders?|head of data|analysts?|bi team|technical|engineers?|developers?)\b/gi,
  marketer: /\b(marketers?|marketing teams?|lifecycle|growth teams?|demand gen)\b/gi,
  'product-manager': /\b(pms?|product managers?|product teams?|product leaders?|product org)\b/gi,
};
const INDUSTRIES = {
  'financial-services': /\b(banks?|banking|fintech|financial|insurance|insurers?|lending|credit unions?|payments?|applicants?)\b/gi,
  'retail-ecommerce': /\b(retail(ers)?|e-?commerce|shoppers?|checkout|carts?)\b/gi,
  'media-entertainment': /\b(media|streaming|entertainment|gaming|publishers?|subscribers?)\b/gi,
  'b2b-saas': /\b(saas|b2b|trials?|seats)\b/gi,
};
/** How copy refers to each persona as a group. */
const AUDIENCE = { 'product-manager': 'product teams', marketer: 'growth marketers', 'data-leader': 'data teams', executive: 'leadership teams' };
export const AUDIENCE_LABEL = { 'product-manager': 'Product managers', marketer: 'Marketers', 'data-leader': 'Data leaders', executive: 'Executives' };

const PAIN = /\b(can'?t|cannot|don'?t know|struggl\w*|drop(s|ping)?[- ]?offs?|drop out|stall\w*|slow\w*|wait\w*|churn\w*|manual\w*|hard to|no way|blind|guess\w*|frustrat\w*|los(e|ing)|leak\w*|problem\w*|bottleneck\w*|backlog\w*|tickets?|abandon\w*)\b/i;
const CLAIMY = /\b(faster|slower|less|more|fewer|lift|increase[sd]?|higher|lower|saved?|savings|reduc\w*|improve\w*|better|roi|return|boost\w*|cut)\b/i;
const EVENT = /\b(office hours|workshop|webinar|meetup|summit|conference|dinner|roundtable|breakfast|happy hour|training|lunch and learn|booth)\b/i;
const STOP_WORDS = new Set(['the', 'a', 'an', 'our', 'their', 'your', 'my', 'this', 'that', 'next', 'amplitude', 'product', 'session', 'experiment', 'analytics', 'guides', 'ai', 'linkedin', 'q1', 'q2', 'q3', 'q4', 'cfo', 'ceo', 'cto', 'cpo', 'cmo', 'vp', 'pms', 'pm', 'execs', 'it', 'them', 'us', 'everyone', 'anyone', 'people', 'new', 'all', 'each', 'every', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']);

// ---------------------------------------------------------------------------
// Small text helpers
// ---------------------------------------------------------------------------
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** Lowercase the first letter unless it starts an acronym or a proper name. */
const low = (s) => (!s || /^[A-Z]{2}|^Amplitude|^I\b/.test(s) ? s : s[0].toLowerCase() + s.slice(1));
const noDot = (s) => String(s ?? '').trim().replace(/[.!]+$/, '');
const joinList = (items) => (items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')}, and ${items.at(-1)}`);
const shortName = (product) => product.name.replace(/^Amplitude /, '');
const words = (s) => String(s).toLowerCase().match(/[a-z]{4,}/g) ?? [];
const count = (re, text) => (text.match(re) ?? []).length;

/** Fit text into a limit: as-is, else its first clause, else cut at a word. */
export function fit(text, max) {
  const t = String(text ?? '').trim();
  if (!t || t.length <= max) return t;
  const clause = t.split(/(?<=[,;:])\s+|\s+(?:and|so|but|because)\s+/)[0].replace(/[,;:]$/, '');
  if (clause.length <= max && clause.length >= max * 0.4) return noDot(clause);
  return truncateAtWord(t, max).replace(/…$/, '');
}
/** First candidate that fits, without cutting anything. */
const firstFit = (cands, max) => cands.find((c) => c && c.text && c.text.length <= max);

function best(table, request, context, fallback) {
  let top = fallback;
  let score = 0;
  for (const [key, re] of Object.entries(table)) {
    const s = count(re, request) * 3 + count(re, context);
    if (s > score) { top = key; score = s; }
  }
  return { key: top, sure: score > 0 };
}

// ---------------------------------------------------------------------------
// 1. Read
// ---------------------------------------------------------------------------
/**
 * Read the request and context into an "analysis": the composer's notes.
 * @param {string} request  what the user typed
 * @param {{name: string, text: string}[]} context  pasted or dropped notes
 */
export function read(request, context, brand) {
  const ctxText = context.map((c) => c.text).join('\n\n');
  const all = `${request}\n\n${ctxText}`;

  // Formats: what the request asks for, else a sensible default.
  let formats = FORMATS.filter((f) => f.words.test(request)).map((f) => f.id);
  if (!formats.length && KIT.test(request)) formats = [...KIT_FORMATS];
  const asked = formats.length > 0;
  const event = EVENT.exec(all)?.[1]?.toLowerCase() ?? null;
  if (!formats.length) formats = [event && !/\bfollow[- ]?up\b/i.test(request) ? 'flyer' : 'one-pager'];

  const product = best(PRODUCTS, request, ctxText, 'analytics');
  const persona = best(PERSONAS, request, ctxText, 'product-manager');
  const industry = best(INDUSTRIES, request, ctxText, null);

  // Numbers: approved proof points are fine; anything else is held back.
  const approvedAll = allProofPoints(brand.messaging);
  const norm = (v) => v.toLowerCase().replace('×', 'x').replace(/\s+/g, '').replace(/hours?|hrs?/, 'h');
  const stats = { approved: [], held: [] };
  for (const m of all.matchAll(/(\d+(?:\.\d+)?)\s?(%|x|×|hours? saved|h saved)(?![\w])\s*([^.\n;:]{0,70})/gi)) {
    const value = `${m[1]}${m[2].startsWith('h') ? 'h' : m[2] === '×' ? 'x' : m[2]}`;
    const label = m[3].trim().replace(/[,)]+$/, '');
    const match = approvedAll.find((pp) => norm(pp.value) === norm(value) && words(pp.label).some((w) => words(label).includes(w)));
    if (match) { if (!stats.approved.includes(match)) stats.approved.push(match); }
    // Only outcome claims are held back; "applications up 30% YoY" is the customer's own fact.
    else if (CLAIMY.test(`${m[0]} ${label}`) && !stats.held.some((s) => s.value === value)) stats.held.push({ value, label: fit(label, 60) });
  }

  // Quotes: keep attributed ones; ask about the rest.
  const quotes = [];
  const unattributed = [];
  for (const m of all.matchAll(/[“"]([^”"\n]{20,240})[”"]\s*(?:[—–-]+\s*|,\s*(?:said\s+)?)?([A-Z][\w.'’-]+(?:\s+[A-Z][\w.'’-]+){1,3})?(?:\s*,\s*([^\n“"]{2,60}))?/g)) {
    if (m[2]) quotes.push({ text: m[1].trim(), name: m[2].trim(), role: (m[3] ?? '').trim().replace(/[.)]+$/, '') });
    else unattributed.push(m[1].trim());
  }

  // Bullets, pains and explicit "Label: value" lines.
  const lines = ctxText.split('\n').map((l) => l.trim()).filter(Boolean);
  const bullets = [...new Set(lines.map((l) => /^(?:[-*•‣]|\d+[.)])\s+(.{8,200})$/.exec(l)?.[1]).filter(Boolean).map((b) => noDot(b)))];
  const prose = lines.filter((l) => !/^(?:[-*•‣#]|\d+[.)])/.test(l) && !/^[\w ]{2,20}:\s/.test(l)).join(' ');
  // Pains: sentences and bullets that describe a problem, in the user's words.
  const pains = [...sentences(prose), ...bullets.map((b) => `${cap(b)}.`)].filter((s) => PAIN.test(s) && s.length <= 200).slice(0, 3);
  const explicit = {};
  for (const m of all.matchAll(/^\s*(headline|title|cta|call to action|subhead|campaign|event|account|customer|prospect)\s*[:–-]\s*(.{3,120})$/gim)) {
    const key = { title: 'headline', 'call to action': 'cta', customer: 'account', prospect: 'account' }[m[1].toLowerCase()] ?? m[1].toLowerCase();
    explicit[key] ??= m[2].trim().replace(/^["“]|["”]$/g, '');
  }
  const details = [];
  for (const m of ctxText.matchAll(/^\s*(when|where|who|date|time|location|venue|cost|format)\s*[:–-]\s*(.{2,60})$/gim)) {
    const label = { date: 'When', time: 'When', location: 'Where', venue: 'Where' }[m[1].toLowerCase()] ?? cap(m[1].toLowerCase());
    if (!details.some((d) => d.label === label)) details.push({ label, value: fit(m[2].trim(), 36) });
  }
  const url = [...all.matchAll(/\b(?:https?:\/\/)?((?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|io|co|org|net|ai|dev)(?:\/[^\s),]*)?)/gi)].map((m) => m[1]).sort((a, b) => b.includes('amplitude') - a.includes('amplitude'))[0] ?? null;

  return {
    request: request.trim(),
    context: context.map((c) => ({ name: c.name, words: (c.text.match(/\S+/g) ?? []).length })),
    formats, formatsAsked: asked,
    product: product.key, productSure: product.sure,
    persona: persona.key, personaSure: persona.sure,
    industry: industry.key,
    target: explicit.account ?? findTarget(request) ?? findTarget(ctxText),
    stats, quotes, unattributed, bullets, pains, explicit, details, url, event,
    options: { short: false, leadWithStat: false, theme: null, dropQuote: false },
  };
}

/** "One-pager for Northwind Bank's product team" → "Northwind Bank". */
function findTarget(text) {
  for (const m of text.matchAll(/\b(?:for|with|to)\s+((?:[A-Z][\w&.'’-]*)(?:\s+(?:[A-Z][\w&.'’-]*|&|of))*)/g)) {
    const name = m[1].replace(/['’]s$/, '').replace(/\s+(?:&|of)$/, '').trim();
    const first = name.split(/\s+/)[0].toLowerCase().replace(/['’]s$/, '');
    if (STOP_WORDS.has(first) || name.length < 2 || /^[A-Z]{2,4}$/.test(name)) continue;
    return name;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 2. Compose
// ---------------------------------------------------------------------------
const IMAGE_FOR = [
  [/drop[- ]?off|funnel|onboarding|checkout|conversion|applicants?|signup/i, 'funnel-chart'],
  [/retention|churn|engagement|subscri|lifetime/i, 'retention-curves'],
];

/** Everything the writers share: approved messaging for this request. */
function story(a, brand) {
  const found = lookupMessaging(brand.messaging, { product: a.product, persona: a.persona, industry: a.industry });
  const p = found.product;
  // Approved proof points for this product; ones the notes mention go first.
  const mentioned = (pp) => a.stats.approved.some((m) => m.value === pp.value && m.label === pp.label);
  const proofs = [...(p.proofPoints ?? [])].sort((x, y) => mentioned(y) - mentioned(x));
  const blob = `${a.request} ${a.pains.join(' ')} ${a.bullets.join(' ')}`;
  const image = IMAGE_FOR.find(([re]) => re.test(blob))?.[1] ?? (a.product === 'ai-agents' ? 'thermal-field' : 'funnel-chart');
  return { found, p, persona: found.persona, ind: found.industry, proofs, audience: AUDIENCE[a.persona] ?? 'teams', image };
}

/** Headline candidates, best first, each with where it came from. */
export function headlineOptions(a, brand) {
  const s = story(a, brand);
  const out = [];
  if (a.explicit.headline) out.push({ text: a.explicit.headline, from: 'Your notes' });
  if (a.options.leadWithStat && s.proofs[0]) out.push({ text: cap(`${s.proofs[0].value} ${s.proofs[0].label}`), from: 'Approved proof point (sample)' });
  (s.ind?.hooks ?? []).forEach((hook) => out.push({ text: hook, from: `Approved messaging: ${s.ind.name} hook` }));
  out.push({ text: noDot(s.p.oneLiner), from: `Approved messaging: ${s.p.name} one-liner` });
  s.p.valueProps.forEach((v) => out.push({ text: v.title, from: `Approved messaging: ${s.p.name} value prop` }));
  return out.filter((c, i) => out.findIndex((d) => d.text === c.text) === i);
}

/** A subhead that never repeats the headline. */
function subFor(head, s, max) {
  const [v1, v2] = s.p.valueProps;
  return fit(head.text === noDot(s.p.oneLiner) ? `${v1.body} ${v2.body}` : `${s.p.oneLiner} ${v1.body}`, max);
}

function challengeText(a, s) {
  if (a.pains.length) return { text: fit(a.pains.join(' '), 320), from: 'Your notes' };
  const pains = (s.persona?.pains ?? []).map(low);
  const lead = s.ind ? `${s.ind.context} ` : '';
  return { text: fit(`${lead}What we hear from ${s.audience}: ${joinList(pains)}.`, 320), from: `Approved messaging: ${s.persona?.name ?? 'persona'} pains${s.ind ? ` and ${s.ind.name} context` : ''}` };
}

/** One writer per template. Each returns { input, sources }. */
const WRITERS = {
  'one-pager'(a, s, note) {
    const head = firstFit(headlineOptions(a, a.brand), 72);
    const slots = {
      headline: head.text,
      subhead: subFor(head, s, 170),
      hero_image: s.image,
      solution_points: s.p.valueProps.slice(0, a.options.short ? 2 : 3).map((v) => ({ title: fit(v.title, 34), body: fit(v.body, 140) })),
      cta: fit(a.explicit.cta ?? 'Book a 30-minute working session with our team.', 72),
    };
    note('Headline', head.from);
    note('Subhead and solution points', `Approved messaging: ${s.p.name}`);
    if (a.target) { slots.target_name = fit(a.target, 36); note('Account', 'Your request'); }
    const ch = challengeText(a, s);
    slots.challenge = ch.text;
    note('Challenge', ch.from);
    const stats = s.proofs.filter((pp) => pp.label.length <= 48).slice(0, a.options.short ? 1 : 2);
    if (stats.length) { slots.stats = stats.map((pp) => ({ value: pp.value, label: pp.label })); note('Stats', 'Approved proof points (sample)'); }
    if (a.quotes[0] && !a.options.dropQuote && !a.options.short) { slots.quote = { text: fit(a.quotes[0].text, 140), name: fit(a.quotes[0].name, 36), role: fit(a.quotes[0].role || 'Customer', 56) }; note('Quote', 'Your notes'); }
    if (a.url) slots.cta_link = fit(a.url, 40);
    note('Image', 'Approved image library');
    return slots;
  },

  deck(a, s, note) {
    const head = firstFit(headlineOptions(a, a.brand), 64);
    const ch = challengeText(a, s);
    const fromNotes = [...a.pains, ...a.bullets.map((b) => `• ${b}`)].join('\n');
    const slides = [];
    slides.push({ layout: 'title', slots: { eyebrow: fit(a.target ? `Prepared for ${a.target}` : s.p.name, 40), title: head.text, subtitle: head.text === noDot(s.p.oneLiner) ? fit(s.p.valueProps[0].body, 110) : fit(s.p.oneLiner, 110) }, notes: fit(`Purpose: ${a.request}`, 1500) });
    if (!a.options.short) {
      const agenda = a.bullets.length >= 2 && a.bullets.length <= 6 && a.bullets.every((b) => b.length <= 48)
        ? a.bullets : ['Where things stand', `How ${shortName(s.p)} helps`, 'Proof', 'Next steps'];
      slides.push({ layout: 'agenda', slots: { items: agenda.map((x) => cap(x)) }, notes: 'Keep this quick. Ask if anything is missing.' });
    }
    const [first, ...rest] = sentences(ch.text);
    slides.push({ layout: 'statement', slots: { statement: fit(first ?? ch.text, 110), support: fit(rest.join(' ') || s.p.oneLiner, 150) }, notes: fit(fromNotes ? `From the notes:\n${fromNotes}` : 'Pause here. This is the problem we solve.', 1500) });
    slides.push({ layout: 'bullets', slots: { eyebrow: 'How teams fix it', title: fit(`How ${s.p.name} helps`, 60), points: s.p.valueProps.map((v) => fit(v.body, 90)) }, notes: s.p.valueProps.map((v) => `${v.title}: ${v.body}`).join('\n') });
    const stats = s.proofs.filter((pp) => pp.label.length <= 70).slice(0, a.options.short ? 1 : 2);
    const statSlides = stats.map((pp) => ({ layout: 'stat', slots: { value: pp.value, label: pp.label }, notes: 'Sample proof point. Confirm the current figure with product marketing before presenting.' }));
    if (a.options.leadWithStat) slides.splice(1, 0, ...statSlides); else slides.push(...statSlides);
    if (a.quotes[0] && !a.options.dropQuote && !a.options.short) slides.push({ layout: 'quote', slots: { quote: fit(a.quotes[0].text, 200), name: fit(a.quotes[0].name, 40), role: fit(a.quotes[0].role || 'Customer', 60) } });
    slides.push({ layout: 'closing', slots: { title: 'Next steps', cta: fit(a.explicit.cta ?? 'A 30-minute working session with your team.', 90) }, notes: 'Agree on one next step and a date before you leave the room.' });
    note('Title slide', head.from);
    note('Problem slide', ch.from);
    note('Solution slide', `Approved messaging: ${s.p.name}`);
    if (stats.length) note('Stat slides', 'Approved proof points (sample)');
    if (fromNotes) note('Speaker notes', 'Your notes, so nothing you pasted is lost');
    return { deck: { title: fit(a.target ? `${a.target} × Amplitude` : s.p.name, 60), theme: a.options.theme === 'ink' ? 'ink' : 'paper' }, slides };
  },

  'social-card'(a, s, note) {
    const head = firstFit(headlineOptions(a, a.brand), 56);
    const found = s.proofs.find((x) => x.label.length <= 44 && x.value.length <= 6);
    const pp = found && (a.options.leadWithStat || !a.options.short) ? found : null;
    // A big stat takes the space a long support line would use, so with a stat
    // the support line must be one that fits in two short lines (or none).
    const support = firstFit(s.p.valueProps.map((v) => ({ text: v.body })), pp ? 52 : 80);
    const slots = { theme: a.options.theme ?? 'blue', eyebrow: fit(shortName(s.p), 28), headline: head.text, support: support?.text, cta: fit(a.explicit.cta ?? 'See how it works', 28), handle: 'amplitude.com' };
    note('Headline', head.from);
    if (support) note('Support line', `Approved messaging: ${s.p.name}`);
    if (pp) { slots.stat_value = pp.value; slots.stat_label = pp.label; note('Stat', 'Approved proof point (sample)'); }
    return slots;
  },

  'ad-set'(a, s, note) {
    const head = firstFit(headlineOptions(a, a.brand), 40);
    const support = firstFit(s.p.valueProps.map((v) => ({ text: v.body })), 90);
    note('Headline', head.from);
    note('Support line', `Approved messaging: ${s.p.name}`);
    if (a.explicit.campaign) note('Campaign name', 'Your notes');
    return { campaign: fit(a.explicit.campaign ?? `${shortName(s.p)} ${/\blaunch/i.test(a.request) ? 'launch' : 'campaign'}`, 40), theme: a.options.theme ?? 'blue', headline: head.text, support: support?.text, cta: fit(a.explicit.cta ?? 'See how it works', 16) };
  },

  flyer(a, s, note) {
    const head = firstFit(headlineOptions(a, a.brand), 56);
    const highlights = (a.bullets.filter((b) => b.length >= 20 && b.length <= 84).length >= 2 ? a.bullets.filter((b) => b.length >= 20 && b.length <= 84) : s.p.valueProps.map((v) => noDot(v.body))).slice(0, 3);
    const eventName = a.explicit.event ?? (a.event ? `${shortName(s.p)} ${a.event}` : shortName(s.p));
    const slots = {
      theme: a.options.theme === 'paper' ? 'paper' : 'blue',
      eyebrow: fit(eventName, 40),
      headline: head.text,
      subhead: subFor(head, s, 140),
      highlights,
      cta: fit(a.explicit.cta ?? (a.event ? 'Save your seat' : 'Book a slot with the team'), 48),
    };
    if (a.details.length) { slots.details = a.details.slice(0, 3); note('Details', 'Your notes'); }
    if (a.url) slots.url = fit(a.url, 36);
    note('Headline', head.from);
    note('Highlights', a.bullets.length >= 2 ? 'Your notes' : `Approved messaging: ${s.p.name}`);
    return slots;
  },

  'web-page'(a, s, note) {
    const head = firstFit(headlineOptions(a, a.brand), 64);
    const slots = {
      eyebrow: fit(s.p.name, 40),
      headline: head.text,
      subhead: subFor(head, s, 180),
      primary_cta: fit(a.explicit.cta ?? 'Get a demo', 20),
      secondary_cta: 'See how it works',
      hero_image: s.image,
      features_title: fit(`What you can do with ${shortName(s.p)}`, 56),
      features: s.p.valueProps.slice(0, 3).map((v) => ({ title: fit(v.title, 36), body: fit(v.body, 140) })),
      closing_headline: fit(s.ind?.hooks?.[1] ?? `See ${shortName(s.p)} on your own data`, 56),
      closing_cta: 'Get a demo',
    };
    const stats = s.proofs.filter((pp) => pp.label.length <= 44).slice(0, a.options.short ? 1 : 3);
    if (stats.length) { slots.stats = stats.map((pp) => ({ value: pp.value, label: pp.label })); note('Stats', 'Approved proof points (sample)'); }
    if (a.quotes[0] && !a.options.dropQuote && !a.options.short) { slots.quote = { text: fit(a.quotes[0].text, 160), name: fit(a.quotes[0].name, 36), role: fit(a.quotes[0].role || 'Customer', 56) }; note('Quote', 'Your notes'); }
    note('Headline', head.from);
    note('Features', `Approved messaging: ${s.p.name}`);
    return slots;
  },
};

/**
 * Write one draft per requested format.
 * @returns {{ format, templateId, input, sources: {part, from}[] }[]}
 */
export function compose(a, brand) {
  return a.formats.map((id) => {
    const format = FORMATS.find((f) => f.id === id);
    const s = story(a, brand);
    const sources = [];
    const note = (part, from) => sources.push({ part, from });
    const written = WRITERS[format.template]({ ...a, brand }, s, note);
    const base = { purpose: fit(a.request, 160), product: a.product, persona: s.persona?.name ?? a.persona, industry: s.ind?.name ?? undefined };
    const input = format.template === 'deck' ? { ...base, ...written } : { ...base, slots: clean(written) };
    return { format, templateId: format.template, input, sources };
  });
}
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));

// ---------------------------------------------------------------------------
// 3. Questions: ask instead of inventing
// ---------------------------------------------------------------------------
/**
 * @param drafts  compose() output, each with `ev` (evaluateState result) added
 * @returns {{ id, kind: 'input'|'quote'|'info', tone?, title, body?, placeholder?, quote?, items?, copy? }[]}
 */
export function questions(a, drafts, channel) {
  const out = [];
  const needsTarget = a.formats.some((f) => f === 'one-pager' || f === 'deck');
  if (needsTarget && !a.target) out.push({ id: 'target', kind: 'input', title: 'Who is this for?', body: 'Name the account and I’ll put it on the cover.', placeholder: 'Northwind Bank' });
  if (a.unattributed[0] && !a.quotes.length) out.push({ id: 'quote', kind: 'quote', title: 'Who said this?', body: 'I only use quotes with a name and role.', quote: a.unattributed[0] });
  if (a.formats.includes('flyer') && !a.details.length) out.push({ id: 'details', kind: 'input', title: 'When and where is it?', body: 'One per line, like “When: Thursday 12:00”.', placeholder: 'When: Thursdays, 12:00 to 1:30 PM\nWhere: 4th floor, Bayview room', multiline: true });
  if (a.stats.held.length) {
    out.push({ id: 'claims', kind: 'info', tone: 'warning', title: a.stats.held.length === 1 ? 'Left out a number that isn’t an approved proof point' : `Left out ${a.stats.held.length} numbers that aren’t approved proof points`,
      items: a.stats.held.map((s) => `${s.value} ${s.label}`.trim()),
      copy: `Hi ${channel}, could these be added as approved proof points? ${a.stats.held.map((s) => `“${s.value} ${s.label}”`.trim()).join('; ')}. Source: …`, copyLabel: 'Copy request' });
  }
  const gates = [...new Map(drafts.flatMap((d) => d.ev.gate.triggered).map((g) => [g.id, g])).values()];
  for (const g of gates) {
    out.push({ id: `gate-${g.id}`, kind: 'info', tone: 'draft', title: `${g.label}: ${g.blockExport ? 'needs a brand review before export' : 'marked DRAFT until reviewed'}`,
      body: g.message, copy: `Hi ${channel}, I made ${drafts.map((d) => d.format.label.toLowerCase()).join(', ')} for “${a.request}” with Brand Brain. Could someone review it?`, copyLabel: 'Copy review request' });
  }
  return out;
}

/** Apply an answer to a question, then the caller composes again. */
export function answer(a, id, value) {
  const next = structuredClone(a);
  if (id === 'target') next.target = value.trim() || null;
  if (id === 'quote') next.quotes = [{ text: a.unattributed[0], name: value.name.trim(), role: value.role.trim() }];
  if (id === 'details') {
    next.details = value.split('\n').map((l) => /^\s*([\w ]{2,10})\s*[:–-]\s*(.+)$/.exec(l)).filter(Boolean).map((m) => ({ label: cap(m[1].trim()), value: fit(m[2].trim(), 36) })).slice(0, 3);
  }
  return next;
}

// ---------------------------------------------------------------------------
// 4. Refine: plain-language follow-ups
// ---------------------------------------------------------------------------
export const SUGGESTIONS = ['Make it shorter', 'Lead with the stat', 'For executives', 'Headline options', 'Dark theme', 'Add a social card'];

/**
 * Understand a follow-up. Returns the new analysis, a short reply, and
 * whether to show headline options. Unknown requests say so honestly.
 */
export function refine(a, text, brand) {
  const t = text.toLowerCase();
  const next = structuredClone(a);
  const did = [];
  let showHeadlines = false;

  const hit = (re) => new RegExp(re.source, 'i').test(t); // fresh, non-global copy
  const persona = Object.keys(PERSONAS).find((k) => hit(PERSONAS[k]));
  if (/\bfor\b|\baudience\b|\btechnical\b/.test(t) && persona && persona !== a.persona) { next.persona = persona; did.push(`wrote it for ${AUDIENCE_LABEL[persona].toLowerCase()}`); }

  const product = Object.keys(PRODUCTS).find((k) => hit(PRODUCTS[k]));
  if (/\b(about|switch|focus|instead|use)\b/.test(t) && product && product !== a.product) { next.product = product; did.push(`switched the story to ${brand.messaging.products[product].name}`); }

  if (/\b(short|shorter|tighter|concise|less|trim|cut)\b/.test(t)) { next.options.short = true; did.push('cut it down to the essentials'); }
  if (/\b(longer|more detail|expand|everything|full)\b/.test(t)) { next.options.short = false; did.push('put the full story back'); }
  if (/\b(stat|number|proof|data point)\b/.test(t) && /\b(lead|open|start|first|headline|front)\b/.test(t)) { next.options.leadWithStat = true; did.push('led with the strongest approved proof point'); }
  if (/\b(dark|ink|black)\b/.test(t)) { next.options.theme = 'ink'; did.push('switched to the dark theme where the format has one'); }
  if (/\b(light|paper|white)\b/.test(t)) { next.options.theme = 'paper'; did.push('switched to the light theme'); }
  if (/\bblue\b/.test(t)) { next.options.theme = 'blue'; did.push('switched to the blue theme'); }
  if (/\b(no|remove|drop|without)\b.*\bquote\b/.test(t)) { next.options.dropQuote = true; did.push('took the quote out'); }

  const headlineSet = /headline\s*(?:to|:|should be)\s*["“]?(.{4,90}?)["”]?\s*$/i.exec(text);
  if (headlineSet) { next.explicit.headline = cap(noDot(headlineSet[1])); did.push('used your headline'); }
  else if (/\b(headline|title)s?\b/.test(t) && /\b(options?|alternatives?|variations?|ideas?|other|different)\b/.test(t)) showHeadlines = true;
  const ctaSet = /\bcta\s*(?:to|:|should be)\s*["“]?(.{3,60}?)["”]?\s*$/i.exec(text);
  if (ctaSet) { next.explicit.cta = cap(noDot(ctaSet[1])); did.push('used your call to action'); }

  const adds = FORMATS.filter((f) => f.words.test(t) && !next.formats.includes(f.id));
  if (/\b(add|also|plus|and a|make a)\b/.test(t) && adds.length) { next.formats.push(...adds.map((f) => f.id)); did.push(`added ${joinList(adds.map((f) => `a ${f.label.toLowerCase()}`))}`); }
  const only = FORMATS.filter((f) => f.words.test(t));
  if (/\bjust\b|\bonly\b/.test(t) && only.length) { next.formats = only.map((f) => f.id); did.push(`kept just the ${joinList(only.map((f) => f.label.toLowerCase()))}`); }

  if (showHeadlines) return { analysis: a, reply: 'Here are headlines from approved messaging that fit. Pick one, or write your own as “Headline: …”.', showHeadlines: true };
  if (!did.length) {
    return { analysis: a, understood: false,
      reply: 'The prototype only understands a few kinds of change: shorter, longer, an audience (“for executives”), a product, “lead with the stat”, a theme, headline options, “Headline: …”, “CTA: …”, or adding a format. In Claude or ChatGPT the model handles any request.' };
  }
  return { analysis: next, reply: `Done: I ${joinList(did)}.`, understood: true };
}
