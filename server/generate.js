/**
 * The generation pipeline shared by the MCP tools, `npm run demo` and tests:
 *
 *   prepare (template hook, e.g. logo)  →  validate slots  →  brand check
 *   →  review gates  →  render HTML  →  Chrome: fit check + PDF + preview PNG
 *   →  log
 *
 * If validation finds errors, nothing is rendered: the errors go back to the
 * AI, which rewrites the named slots and tries again.
 */
import { existsSync } from 'node:fs';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { p } from './paths.js';
import { imageOptions, loadBrand, loadTemplate, renderEnv } from './load.js';
import { exportWithChrome } from './exporters/chrome.js';
import { hasErrors, validateDeck, validateSlots } from '../core/validate.js';
import { checkDeck, checkDocument } from '../core/checker.js';
import { deckTexts, documentTexts, evaluateGates } from '../core/gates.js';
import { renderDeck, renderDocument } from '../core/render.js';
import { slugify } from '../core/text.js';

function stamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/** Is the dev server up? Then previews get a nicer http:// link. */
async function previewBase(config) {
  if (!config.previewBaseUrl) return null;
  try {
    const res = await fetch(`${config.previewBaseUrl}/__health`, { signal: AbortSignal.timeout(400) });
    return res.ok ? config.previewBaseUrl : null;
  } catch {
    return null;
  }
}

export function outOfScopeMessage(config, asked) {
  return `There's no approved Brand Brain template for ${asked ? `"${asked}"` : 'that'} yet, so please don't improvise one. ` +
    `Ask the brand team in ${config.brandHelpChannel}: they can make it or point you to an approved asset.`;
}

/**
 * Validate + check + gate without rendering. Used by check_copy and by generate().
 */
export async function evaluate(template, input, brand) {
  const { schema } = template;
  const ctx = { imageOptions: imageOptions(brand) };
  const common = { rules: brand.rules, messaging: brand.messaging, config: brand.config };
  let result;
  if (schema.kind === 'deck') {
    const v = validateDeck(schema, { deck: input.deck, slides: input.slides }, ctx);
    const check = checkDeck({ schema, deck: v.deck, slides: v.slides, validationIssues: v.issues, ...common });
    result = { validated: { deck: v.deck, slides: v.slides }, issues: v.issues, check, texts: deckTexts(v.deck, v.slides) };
  } else {
    const v = validateSlots(schema.slots, input.slots ?? {}, ctx);
    const check = checkDocument({ schema, slots: v.slots, validationIssues: v.issues, ...common });
    result = { validated: { slots: v.slots }, issues: v.issues, check, texts: documentTexts(v.slots) };
  }
  result.gate = evaluateGates(brand.config.reviewGates, { purpose: input.purpose ?? '', texts: result.texts, channel: brand.config.brandHelpChannel });
  result.ok = !hasErrors(result.issues);
  return result;
}

/**
 * @param {string} templateId
 * @param {object} input   { purpose, target_domain?, product?, persona?, industry?, slots } or { purpose, deck, slides }
 * @param {object} [opts]  { pdf = true, screenshot = true, outDir, lineage }
 *   lineage: { version, parent } when this is an edited version of an earlier asset (the in-chat card)
 */
export async function generate(templateId, input, { pdf = true, screenshot = true, outDir, lineage } = {}) {
  const brand = await loadBrand();
  const { config } = brand;
  const template = await loadTemplate(templateId);
  if (!template || template.schema.status !== 'available') {
    return { ok: false, stage: 'scope', message: outOfScopeMessage(config, templateId) };
  }
  const { schema } = template;

  // 1. Template hook (the one-pager fetches the company logo here).
  const notes = [];
  if (template.handler?.prepare) {
    const prepared = await template.handler.prepare(structuredClone(input), { config });
    input = prepared.input;
    notes.push(...(prepared.notes ?? []));
  }

  // 2–4. Validate, check, gate.
  const result = await evaluate(template, input, brand);
  if (!result.ok) {
    return { ok: false, stage: 'validation', template: schema, issues: result.issues, check: result.check, notes };
  }

  // 5. Render.
  const isDeck = schema.kind === 'deck';
  const label = isDeck ? result.validated.deck.title : result.validated.slots.target_name;
  const dir = outDir ?? p(config.outputDir ?? 'output');
  // Names are stamped to the second; two in the same second (an edit saved right away) get -2, -3…
  const stem = `${templateId}-${slugify(label)}-${stamp()}`;
  let fileBase = stem;
  for (let n = 2; existsSync(join(dir, `${fileBase}.json`)); n++) fileBase = `${stem}-${n}`;
  const meta = {
    title: label,
    mode: 'standalone',
    fileBase,
    channel: config.brandHelpChannel,
    purpose: input.purpose ?? '',
    generatedAt: new Date().toISOString(),
    gate: result.gate,
    check: { score: result.check.score, pass: result.check.pass, issues: result.check.issues },
  };
  const html = renderHtml(template, result, meta, renderEnv(brand));

  await mkdir(dir, { recursive: true });
  const htmlPath = join(dir, `${fileBase}.html`);
  const inputPath = join(dir, `${fileBase}.json`);
  await writeFile(htmlPath, html);
  await writeFile(inputPath, JSON.stringify({ template: templateId, ...lineage, input: { ...input, slots: stripImages(input.slots) } }, null, 2));

  // 6. Chrome: fit check, PDF (unless blocked), preview image.
  let exported = { fit: null, pdfPath: null, preview: null };
  let exportError = null;
  try {
    exported = await exportWithChrome(htmlPath, {
      kind: schema.kind,
      pdfPath: pdf && !result.gate.blockExport ? join(dir, `${fileBase}.pdf`) : null,
      screenshot,
    });
  } catch (error) {
    exportError = error.message;
  }

  const base = await previewBase(config);
  const outRel = (config.outputDir ?? 'output').replace(/\/$/, '');
  const previewUrl = base && !outDir ? `${base}/${outRel}/${fileBase}.html` : pathToFileURL(htmlPath).href;

  const out = {
    ok: true,
    id: fileBase,
    templateId,
    input, // after the template hook (e.g. with the fetched logo), so it can be re-rendered as-is
    template: schema,
    label,
    files: { html: htmlPath, pdf: exported.pdfPath, input: inputPath },
    previewUrl,
    fit: exported.fit,
    pdfSkipped: result.gate.blockExport ? 'export blocked by review gate' : exported.pdfSkipped,
    exportError,
    gate: result.gate,
    check: result.check,
    notes,
    preview: exported.preview,
    slideCount: isDeck ? result.validated.slides.length : undefined,
  };
  await logGeneration(dir, templateId, input, out);
  return out;
}

function renderHtml(template, result, meta, env) {
  return template.schema.kind === 'deck'
    ? renderDeck({ template, deck: result.validated.deck, slides: result.validated.slides, meta, env })
    : renderDocument({ template, slots: result.validated.slots, meta, env });
}

/**
 * Render an already-generated asset again, without saving files or opening
 * Chrome. The in-chat card uses it: mode "hub" gives the editable preview
 * (edits are posted to the page around it), with no toolbar.
 */
export async function renderView(templateId, input, { mode = 'hub', title } = {}) {
  const brand = await loadBrand();
  const template = await loadTemplate(templateId);
  if (!template) throw new Error(`Unknown template "${templateId}".`);
  const result = await evaluate(template, input, brand);
  const meta = {
    title: title ?? (template.schema.kind === 'deck' ? result.validated.deck?.title : result.validated.slots?.target_name) ?? template.schema.name,
    mode,
    channel: brand.config.brandHelpChannel,
    purpose: input.purpose ?? '',
    gate: result.gate,
    check: { score: result.check.score, pass: result.check.pass, issues: result.check.issues },
  };
  return { html: renderHtml(template, result, meta, renderEnv(brand)), result, template };
}

/** Don't store uploaded image data in the saved input. */
function stripImages(slots) {
  if (!slots) return slots;
  const copy = { ...slots };
  for (const [k, v] of Object.entries(copy)) if (v && typeof v === 'object' && typeof v.src === 'string' && v.src.startsWith('data:')) copy[k] = { ...v, src: '(embedded image)' };
  return copy;
}

/** One line per generation in output/generation-log.jsonl (local audit trail). */
async function logGeneration(dir, templateId, input, out) {
  const line = {
    at: new Date().toISOString(),
    user: userInfo().username,
    template: templateId,
    label: out.label,
    purpose: input.purpose ?? '',
    product: input.product, persona: input.persona, industry: input.industry,
    score: out.check.score,
    pass: out.check.pass,
    gates: out.gate.triggered.map((g) => g.id),
    fit: out.fit?.ok ?? null,
    pdf: !!out.files.pdf,
    html: out.files.html,
  };
  await appendFile(join(dir, 'generation-log.jsonl'), JSON.stringify(line) + '\n');
}
