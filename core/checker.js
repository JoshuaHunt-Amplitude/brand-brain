/**
 * Brand checker: scores content against the brand's writing rules, claim
 * rules and density guidance.
 *
 *   score = 100 − (errors × 15) − (warnings × 5) − (tips × 1)   (weights in config)
 *   pass  = no errors and score ≥ checker.passScore
 *
 * To improve the checker over time, the brand team edits
 * brand/guidelines/writing-rules.json: add a banned phrase, a style pattern or
 * a product-name fix and every future output is checked against it.
 *
 * Runs in Node and the browser.
 */
import { collectText, sentences, wordCount } from './text.js';

const issue = (level, path, code, message, fix) => ({ level, path, code, message, ...(fix ? { fix } : {}) });
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Find the slot definition for a path like "solution_points[1].title". */
function defForPath(slotDefs, path) {
  const parts = path.replace(/\[\d+\]/g, '').split('.');
  let def = slotDefs[parts[0]];
  for (const part of parts.slice(1)) {
    if (!def) return undefined;
    if (def.type === 'list') def = def.item?.type ? def.item : def.item?.[part];
    else if (def.type === 'group') def = def.fields?.[part];
    else return undefined;
  }
  // A list of plain strings: the path ends at the list itself.
  if (def?.type === 'list' && def.item?.type) return def.item;
  return def;
}

function approvedClaims(messaging) {
  const out = new Map();
  for (const product of Object.values(messaging?.products ?? {})) {
    for (const point of product.proofPoints ?? []) {
      out.set(String(point.value).replace(/\s+/g, '').toLowerCase(), point);
    }
  }
  return out;
}

/** Writing-rule checks on one piece of text. */
function checkText({ path, text, def }, rules, properNouns, out) {
  const lower = text.toLowerCase();

  for (const { phrase, suggest } of rules.bannedPhrases ?? []) {
    const re = new RegExp(`(^|[^\\w-])${escapeRegex(phrase.toLowerCase())}($|[^\\w-])`);
    if (re.test(lower)) out.push(issue('warning', path, 'banned-phrase', `"${phrase}" is on the brand's avoid list.`, suggest));
  }

  for (const rule of rules.styleRules ?? []) {
    const re = new RegExp(rule.pattern, `g${rule.flags ?? ''}`);
    const hits = (text.match(re) ?? []).filter((hit) => !(rule.allow ?? []).includes(hit));
    if (hits.length) out.push(issue(rule.level, path, rule.id, rule.message));
  }

  for (const [wrong, right] of Object.entries(rules.productNames ?? {})) {
    if (wrong.startsWith('$')) continue;
    const re = new RegExp(`\\b${escapeRegex(wrong)}\\b`, 'gi');
    for (const hit of text.match(re) ?? []) {
      if (hit !== right) out.push(issue('warning', path, 'product-name', `Write "${right}", not "${hit}".`));
    }
  }

  if (def?.case === 'sentence') {
    const allowed = new Set([...(rules.headlineCase?.allowCapitalized ?? []), ...properNouns]);
    const words = text.split(/\s+/);
    let capitalized = 0;
    for (let i = 1; i < words.length; i++) {
      const word = words[i].replace(/^[^\w]+|[^\w]+$/g, '');
      const afterStop = /[.:?!]$/.test(words[i - 1]);
      if (/^[A-Z][a-z]/.test(word) && !allowed.has(word) && !afterStop) capitalized++;
    }
    if (capitalized >= 2 && capitalized / Math.max(1, words.length - 1) > 0.3) {
      out.push(issue('warning', path, 'title-case', 'This looks like Title Case. Use sentence case: capitalize only the first word and proper nouns.'));
    }
  }
}

function checkClaims(path, value, claims, out) {
  const key = String(value).replace(/\s+/g, '').toLowerCase();
  const match = claims.get(key);
  if (!match) {
    out.push(issue('warning', path, 'unverified-claim',
      `"${value}" isn't an approved proof point.`,
      'Use a number from get_messaging proof points, or remove the stat. Never invent numbers.'));
  } else if (match.sample) {
    out.push(issue('warning', path, 'sample-claim',
      `"${value}" comes from SAMPLE messaging and isn't approved for external use.`,
      'Fine for a prototype. Replace with an approved proof point before sharing.'));
  }
}

/** Collect text + defs for one slot set, then run text and claim checks. */
function checkSlotSet(slotDefs, slots, prefix, ctx, out) {
  const texts = collectText(slots).map((t) => ({ ...t, def: defForPath(slotDefs, t.path) }));
  const content = texts.filter((t) => t.def && t.def.type !== 'locked' && !t.def.noCheck);
  for (const t of content) checkText({ ...t, path: prefix + t.path }, ctx.rules, ctx.properNouns, out);

  for (const [name, def] of Object.entries(slotDefs)) {
    if (def.type === 'list' && def.claims) {
      (slots[name] ?? []).forEach((item, i) => item?.value && checkClaims(`${prefix}${name}[${i}].value`, item.value, ctx.claims, out));
    }
    if (def.type === 'text' && def.claim && slots[name]) checkClaims(prefix + name, slots[name], ctx.claims, out);
  }
  return content;
}

function densityChecks(content, budget, where, out, pathPrefix = '') {
  const words = content.reduce((sum, t) => sum + wordCount(t.text), 0);
  const [idealMin, idealMax] = budget.idealWords ?? [0, Infinity];
  if (budget.maxWords && words > budget.maxWords) {
    out.push(issue('warning', pathPrefix || 'density', 'too-dense',
      `${where} has ${words} words; the brand limit is ${budget.maxWords} (ideal ${idealMin}–${idealMax}).`,
      budget.denseFix ?? 'Cut to one idea per block. Move supporting detail to speaker notes, a follow-up, or a link.'));
  } else if (words > idealMax) {
    out.push(issue('tip', pathPrefix || 'density', 'dense',
      `${where} has ${words} words; it reads best at ${idealMin}–${idealMax}.`, budget.denseFix ?? 'Trim the longest block.'));
  } else if (idealMin && words < idealMin) {
    out.push(issue('tip', pathPrefix || 'density', 'thin',
      `${where} has ${words} words; ${idealMin}+ usually feels complete.`, budget.thinFix ?? 'Add one specific proof point or detail.'));
  }
  if (budget.maxSentenceWords) {
    for (const t of content) {
      for (const s of sentences(t.text)) {
        if (wordCount(s) > budget.maxSentenceWords) {
          out.push(issue('tip', pathPrefix ? `${pathPrefix}.${t.path}` : t.path, 'long-sentence',
            `A ${wordCount(s)}-word sentence: "${s.slice(0, 60)}…". Keep sentences under ${budget.maxSentenceWords} words.`, 'Split it in two.'));
        }
      }
    }
  }
  return words;
}

function score(issues, config) {
  const weights = config?.checker?.weights ?? { error: 15, warning: 5, tip: 1 };
  const total = issues.reduce((sum, i) => sum + (weights[i.level] ?? 0), 0);
  const value = Math.max(0, 100 - total);
  const pass = !issues.some((i) => i.level === 'error') && value >= (config?.checker?.passScore ?? 80);
  return { score: value, pass };
}

/**
 * Check a one-pager (or any "document" template).
 * @param {object} p  { schema, slots, rules, messaging, config, validationIssues }
 */
export function checkDocument({ schema, slots, rules, messaging, config, validationIssues = [] }) {
  const out = [...validationIssues];
  const ctx = {
    rules,
    claims: approvedClaims(messaging),
    properNouns: properNounsFor(slots, messaging),
  };
  const content = checkSlotSet(schema.slots, slots, '', ctx, out);
  const budget = { ...(rules.density?.document ?? {}), ...(schema.density ?? {}) };
  const words = densityChecks(content, budget, 'This page', out);
  return { ...score(out, config), words, budget, issues: dedupe(out) };
}

/**
 * Check a deck, slide by slide, plus deck-level coaching.
 * @param {object} p  { schema, deck, slides, rules, messaging, config, validationIssues }
 */
export function checkDeck({ schema, deck, slides, rules, messaging, config, validationIssues = [] }) {
  const out = [...validationIssues];
  const ctx = {
    rules,
    claims: approvedClaims(messaging),
    properNouns: properNounsFor({ ...deck, ...Object.assign({}, ...slides.map((s) => s.slots)) }, messaging),
  };
  checkSlotSet(schema.deckSlots ?? {}, deck ?? {}, 'deck.', ctx, out);

  const perSlide = slides.map((slide, i) => {
    const layout = schema.layouts[slide.layout];
    const content = checkSlotSet(layout.slots, slide.slots, `slides[${i}].`, ctx, out);
    const budget = { ...(rules.density?.slide ?? {}), ...(layout.density ?? {}) };
    budget.denseFix = `Slide ${i + 1}: move detail into speaker notes, or split it into two slides.`;
    return densityChecks(content, budget, `Slide ${i + 1} (${slide.layout})`, out, `slides[${i}]`);
  });

  // Deck-level coaching.
  const missingNotes = slides.map((s, i) => (!s.notes && !['title', 'section', 'closing'].includes(s.layout) ? i + 1 : null)).filter(Boolean);
  if (missingNotes.length) {
    out.push(issue('tip', 'slides', 'no-notes', `Slides ${missingNotes.join(', ')} have no speaker notes.`, 'Add notes so the slide can stay short and the presenter still has the detail.'));
  }
  for (let i = 2; i < slides.length; i++) {
    if (slides[i].layout === slides[i - 1].layout && slides[i].layout === slides[i - 2].layout) {
      out.push(issue('tip', `slides[${i}]`, 'repetitive', `Slides ${i - 1}–${i + 1} all use the "${slides[i].layout}" layout.`, 'Vary the rhythm: a statement, stat or quote slide breaks up runs of bullets.'));
    }
  }
  if (slides.length && slides[0].layout !== 'title') {
    out.push(issue('tip', 'slides[0]', 'no-title', 'Decks should open with the "title" layout.'));
  }
  return { ...score(out, config), slideWords: perSlide, issues: dedupe(out) };
}

function properNounsFor(slots, messaging) {
  const names = [
    slots?.target_name, slots?.customer, slots?.company,
    messaging?.company?.name,
    ...Object.values(messaging?.products ?? {}).map((p) => p.name),
  ].filter(Boolean).join(' ');
  return names.split(/\s+/).map((w) => w.replace(/[^\w]/g, '')).filter(Boolean);
}

function dedupe(issues) {
  const seen = new Set();
  return issues.filter((i) => {
    const key = `${i.level}|${i.path}|${i.code}|${i.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** One-line plain-English summary of a check result. */
export function summarizeCheck(check) {
  const counts = { error: 0, warning: 0, tip: 0 };
  for (const i of check.issues) counts[i.level] = (counts[i.level] ?? 0) + 1;
  const parts = [`${counts.error} error${counts.error === 1 ? '' : 's'}`, `${counts.warning} warning${counts.warning === 1 ? '' : 's'}`, `${counts.tip} tip${counts.tip === 1 ? '' : 's'}`];
  return `Brand score ${check.score}/100 (${check.pass ? 'pass' : 'needs work'}): ${parts.join(', ')}.`;
}
