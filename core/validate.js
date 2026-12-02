/**
 * Slot validation: checks AI- or human-written content against a template's
 * schema.json before anything is rendered.
 *
 * Every problem becomes an "issue":
 *   { level: 'error' | 'warning' | 'tip', path, code, message, fix }
 * Errors stop generation; the message is written for the AI so it can rewrite
 * exactly what's wrong and try again. That's how "auto-summarize to fit" works:
 * the server rejects, the chat AI summarizes.
 *
 * Slot types: text, list, group, image, choice, locked.
 * Runs in Node and the browser.
 */
import { truncateAtWord, wordCount } from './text.js';

const issue = (level, path, code, message, fix) => ({ level, path, code, message, ...(fix ? { fix } : {}) });

function cleanText(value, def) {
  let text = String(value);
  // Collapse whitespace; multiline slots keep single line breaks.
  text = def.multiline ? text.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n') : text.replace(/\s+/g, ' ');
  return text.trim();
}

function validateText(def, value, path, issues) {
  if (value == null || (typeof value === 'string' && value.trim() === '')) {
    if (def.default !== undefined) return def.default;
    if (def.required) issues.push(issue('error', path, 'required', `${path} is required.`, def.help));
    return undefined;
  }
  if (typeof value !== 'string' && typeof value !== 'number') {
    issues.push(issue('error', path, 'type', `${path} must be text.`));
    return undefined;
  }
  let text = cleanText(value, def);

  const tooManyChars = def.maxChars && text.length > def.maxChars;
  const words = wordCount(text);
  const tooManyWords = def.maxWords && words > def.maxWords;
  if (tooManyChars || tooManyWords) {
    const limit = [def.maxChars && `${def.maxChars} characters`, def.maxWords && `${def.maxWords} words`].filter(Boolean).join(' / ');
    const now = `${text.length} characters, ${words} words`;
    if (def.onTooLong === 'truncate' && def.maxChars) {
      const cut = truncateAtWord(text, def.maxChars);
      issues.push(issue('warning', path, 'truncated', `${path} was too long (${now}; limit ${limit}) and was cut to "${cut}".`, 'Write a shorter version if the cut reads badly.'));
      text = cut;
    } else {
      issues.push(issue('error', path, 'too-long',
        `${path} is too long: ${now}. Limit: ${limit}.`,
        `Rewrite ${path} to about ${Math.round((def.maxChars ?? text.length) * 0.85)} characters. Keep the single most important idea and cut the rest.`));
    }
  }
  if (def.minChars && text.length < def.minChars) {
    issues.push(issue('error', path, 'too-short',
      `${path} is too short: ${text.length} characters. Minimum: ${def.minChars}.`,
      `Add a specific detail to ${path}; the layout needs at least ${def.minChars} characters to look intentional.`));
  }
  return text;
}

function validateImage(def, value, path, issues, ctx) {
  if (value == null || value === '') {
    if (def.required) issues.push(issue('error', path, 'required', `${path} is required.`));
    return undefined;
  }
  const options = def.options === 'approved-images' ? (ctx.imageOptions ?? []) : [];
  const optionId = typeof value === 'string' ? value : value.option;

  if (optionId) {
    const found = options.find((o) => o.id === optionId);
    if (!found) {
      issues.push(issue('error', path, 'unknown-image',
        `${path}: "${optionId}" is not an approved image.`,
        options.length ? `Use one of: ${options.map((o) => o.id).join(', ')}. Or leave it empty.` : 'Leave it empty.'));
      return undefined;
    }
    return { option: found.id, alt: value.alt ?? found.alt ?? '' };
  }
  if (typeof value === 'object' && typeof value.src === 'string') {
    if (!/^(data:(image|video)\/|https:\/\/)/i.test(value.src)) {
      issues.push(issue('error', path, 'bad-image-src', `${path}: images must be an approved option, an https:// URL, or an uploaded file.`));
      return undefined;
    }
    return { src: value.src, alt: String(value.alt ?? '').slice(0, 160), ...(value.kind ? { kind: value.kind } : {}) };
  }
  issues.push(issue('error', path, 'type', `${path} must be an approved image id (a string).`));
  return undefined;
}

function validateChoice(def, value, path, issues) {
  if (value == null || value === '') return def.default;
  if (!def.options.includes(value)) {
    issues.push(issue('error', path, 'bad-choice', `${path}: "${value}" isn't an option.`, `Use one of: ${def.options.join(', ')}.`));
    return def.default;
  }
  return value;
}

function validateFields(fields, value, path, issues, ctx) {
  const out = {};
  for (const [key, def] of Object.entries(fields)) {
    const v = validateSlot(def, value?.[key], `${path}.${key}`, issues, ctx);
    if (v !== undefined) out[key] = v;
  }
  return out;
}

function validateGroup(def, value, path, issues, ctx) {
  const empty = value == null || (typeof value === 'object' && Object.values(value).every((v) => v == null || v === ''));
  if (empty) {
    if (def.required) issues.push(issue('error', path, 'required', `${path} is required.`, def.help));
    return undefined;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    issues.push(issue('error', path, 'type', `${path} must be an object with: ${Object.keys(def.fields).join(', ')}.`));
    return undefined;
  }
  return validateFields(def.fields, value, path, issues, ctx);
}

function validateList(def, value, path, issues, ctx) {
  if (value == null) value = [];
  if (!Array.isArray(value)) {
    issues.push(issue('error', path, 'type', `${path} must be a list.`));
    return undefined;
  }
  const min = def.minItems ?? (def.required ? 1 : 0);
  if (value.length < min) {
    issues.push(issue('error', path, 'too-few', `${path} needs at least ${min} item${min === 1 ? '' : 's'} (got ${value.length}).`, def.help));
  }
  let items = value;
  if (def.maxItems && value.length > def.maxItems) {
    issues.push(issue('error', path, 'too-many',
      `${path} has ${value.length} items; the layout fits ${def.maxItems}.`,
      `Keep the ${def.maxItems} strongest items, or merge two related ones.`));
    items = value.slice(0, def.maxItems);
  }
  return items.map((item, i) => {
    const itemPath = `${path}[${i}]`;
    // A list's "item" is either one slot definition (list of strings) or a map of fields.
    if (def.item?.type) return validateSlot(def.item, item, itemPath, issues, ctx);
    if (typeof item !== 'object' || item === null) {
      issues.push(issue('error', itemPath, 'type', `${itemPath} must be an object with: ${Object.keys(def.item).join(', ')}.`));
      return {};
    }
    return validateFields(def.item, item, itemPath, issues, ctx);
  }).filter((v) => v !== undefined);
}

export function validateSlot(def, value, path, issues, ctx = {}) {
  switch (def.type) {
    case 'locked':
      if (value != null && value !== '' && value !== def.value) {
        issues.push(issue('tip', path, 'locked', `${path} is locked brand copy; your text was ignored.`));
      }
      return def.value;
    case 'text': return validateText(def, value, path, issues);
    case 'image': return validateImage(def, value, path, issues, ctx);
    case 'choice': return validateChoice(def, value, path, issues);
    case 'group': return validateGroup(def, value, path, issues, ctx);
    case 'list': return validateList(def, value, path, issues, ctx);
    default:
      issues.push(issue('error', path, 'schema', `Unknown slot type "${def.type}" in the template schema.`));
      return undefined;
  }
}

/**
 * Validate a whole set of slots against a slot map.
 * @returns {{ slots: object, issues: object[] }}
 */
export function validateSlots(slotDefs, input = {}, ctx = {}, prefix = '') {
  const issues = [];
  const slots = {};
  for (const [name, def] of Object.entries(slotDefs)) {
    const value = validateSlot(def, input?.[name], prefix + name, issues, ctx);
    if (value !== undefined) slots[name] = value;
  }
  for (const name of Object.keys(input ?? {})) {
    if (!(name in slotDefs)) {
      issues.push(issue('warning', prefix + name, 'unknown-slot',
        `"${prefix + name}" isn't a slot in this template and was ignored.`,
        `Valid slots: ${Object.keys(slotDefs).filter((k) => slotDefs[k].type !== 'locked').join(', ')}.`));
    }
  }
  return { slots, issues };
}

/**
 * Validate a deck: deck-level slots plus a list of slides, each using one
 * layout from the approved library.
 */
export function validateDeck(schema, input = {}, ctx = {}) {
  const issues = [];
  const deck = validateSlots(schema.deckSlots ?? {}, input.deck ?? {}, ctx, 'deck.');
  issues.push(...deck.issues);

  const rawSlides = Array.isArray(input.slides) ? input.slides : [];
  const { minSlides = 1, maxSlides = 40 } = schema.deckRules ?? {};
  if (rawSlides.length < minSlides) issues.push(issue('error', 'slides', 'too-few', `A deck needs at least ${minSlides} slide(s).`));
  if (rawSlides.length > maxSlides) {
    issues.push(issue('error', 'slides', 'too-many', `${rawSlides.length} slides is over the ${maxSlides}-slide limit.`, 'Cut or merge slides; move detail into speaker notes.'));
  }

  const layoutIds = Object.keys(schema.layouts);
  const slides = rawSlides.slice(0, maxSlides).map((raw, i) => {
    const at = `slides[${i}]`;
    const layout = schema.layouts[raw?.layout];
    if (!layout) {
      issues.push(issue('error', `${at}.layout`, 'unknown-layout',
        `Slide ${i + 1}: "${raw?.layout}" isn't an approved layout. Don't invent layouts.`,
        `Use one of: ${layoutIds.join(', ')}.`));
      return null;
    }
    const result = validateSlots(layout.slots, raw.slots ?? {}, ctx, `${at}.`);
    issues.push(...result.issues);
    let notes = typeof raw.notes === 'string' ? raw.notes.trim() : '';
    const maxNotes = schema.deckRules?.maxNotesChars ?? 1500;
    if (notes.length > maxNotes) {
      issues.push(issue('warning', `${at}.notes`, 'truncated', `Slide ${i + 1} speaker notes were cut to ${maxNotes} characters.`));
      notes = truncateAtWord(notes, maxNotes);
    }
    return { layout: raw.layout, slots: result.slots, notes };
  }).filter(Boolean);

  return { deck: deck.slots, slides, issues };
}

export const hasErrors = (issues) => issues.some((i) => i.level === 'error');
