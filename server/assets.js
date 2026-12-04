/**
 * Assets the in-chat card works with.
 *
 * A generate_* tool makes an asset; the card shows it, opens it full screen
 * for edits, and exports the PDF. The card asks for those through tools only
 * it can call (view_asset, save_asset_edits, export_asset; see card.js).
 *
 * Saving edits runs the normal pipeline again (validate → check → gates →
 * render → Chrome), so every version gets its own files in output/ and a line
 * in the generation log, exactly like a chat-made asset.
 *
 * Assets live in memory while the server runs. After a restart (the chat app
 * was reopened and an old card is shown again) they're read back from
 * output/<id>.json. Uploaded images aren't kept in that file, so an old card
 * may show the company name where a fetched logo was.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { p } from './paths.js';
import { loadBrand } from './load.js';
import { generate, renderView } from './generate.js';
import { slugify } from '../core/text.js';

const assets = new Map();

/** "8.5in" → 816, "1080px" → 1080 (CSS pixels, 96 per inch). */
const toPx = (v, fallback) => {
  const m = /^([\d.]+)(px|in)?$/.exec(String(v ?? '').trim());
  return m ? Math.round(Number(m[1]) * (m[2] === 'in' ? 96 : 1)) : fallback;
};
const pageSize = (schema) => (schema.kind === 'deck'
  ? { width: 1920, height: 1080 }
  : { width: toPx(schema.page?.width, 816), height: toPx(schema.page?.height, 1056) });

function statusOf(gate, fit) {
  if (gate.blockExport) return { id: 'blocked', label: 'Needs brand review' };
  if (gate.draft) return { id: 'draft', label: 'Draft' };
  if (fit && !fit.ok) return { id: 'overflow', label: 'Text overflows' };
  return { id: 'ready', label: 'Ready to share' };
}

/** The facts the card shows, plus what it needs to lay out the preview. Small on purpose: the model sees it too. */
function facts({ id, schema, title, version, check, gate, fit, slides, hasPdf }) {
  const issues = check.issues.filter((i) => i.level !== 'tip');
  return {
    id,
    templateId: schema.id ?? null,
    kind: schema.kind,
    format: schema.name,
    title,
    version,
    slides: slides ?? null,
    score: check.score,
    pass: check.pass,
    status: statusOf(gate, fit),
    issues: issues.slice(0, 6).map((i) => ({ level: i.level, path: i.path, message: i.message })),
    issueCount: issues.length,
    exportable: hasPdf && !gate.blockExport,
    exportNote: gate.blockExport ? `Export is blocked until the brand team reviews it.` : hasPdf ? null : fit && !fit.ok ? 'No PDF yet: some text doesn’t fit.' : 'No PDF was made.',
    size: pageSize(schema),
  };
}

/** Keep a freshly generated asset. Returns the card facts. */
export function remember(out, { version = 1, parent = null } = {}) {
  const f = facts({
    id: out.id, schema: { ...out.template, id: out.templateId }, title: out.label, version,
    check: out.check, gate: out.gate, fit: out.fit, slides: out.slideCount, hasPdf: !!out.files.pdf,
  });
  assets.set(out.id, { id: out.id, templateId: out.templateId, input: out.input, version, parent, pdf: out.files.pdf, fit: out.fit, facts: f });
  return f;
}

async function find(id) {
  // Ids are file names in output/: letters, numbers and dashes only.
  if (typeof id !== 'string' || !/^[a-z0-9-]+$/i.test(id)) throw new Error('That asset id isn’t valid.');
  if (assets.has(id)) return assets.get(id);
  const { config } = await loadBrand();
  const dir = p(config.outputDir ?? 'output');
  const file = join(dir, `${id}.json`);
  if (!existsSync(file)) throw new Error('Brand Brain can’t find that asset any more. Ask for it again in the chat.');
  const saved = JSON.parse(await readFile(file, 'utf8'));
  const pdf = join(dir, `${id}.pdf`);
  const asset = { id, templateId: saved.template, input: saved.input, version: saved.version ?? 1, parent: saved.parent ?? null, pdf: existsSync(pdf) ? pdf : null, fit: null, facts: null };
  assets.set(id, asset);
  return asset;
}

/** The asset as an editable page (hub mode: no toolbar, edits are posted to the card). */
export async function viewAsset(id) {
  const asset = await find(id);
  const { html, result, template } = await renderView(asset.templateId, asset.input, { mode: 'hub' });
  const schema = { ...template.schema, id: asset.templateId };
  asset.facts ??= facts({
    id, schema, version: asset.version,
    title: schema.kind === 'deck' ? result.validated.deck?.title : result.validated.slots?.target_name,
    check: result.check, gate: result.gate, fit: asset.fit, slides: result.validated.slides?.length, hasPdf: !!asset.pdf,
  });
  return { html, asset: asset.facts };
}

const toPath = (path) => String(path).split('.').map((k) => (/^\d+$/.test(k) ? Number(k) : k));
function setAt(obj, path, value) {
  let target = obj;
  path.slice(0, -1).forEach((key, i) => {
    if (target[key] == null) target[key] = typeof path[i + 1] === 'number' ? [] : {};
    target = target[key];
  });
  target[path[path.length - 1]] = value;
}
const getAt = (obj, path) => path.reduce((v, k) => (v == null ? undefined : v[k]), obj);

/** Without uploaded image data, for the model's context. */
export function inputForModel(input) {
  return JSON.parse(JSON.stringify(input, (k, v) => (typeof v === 'string' && v.startsWith('data:') ? '(image)' : v)));
}

/**
 * Apply the card's edits and generate the next version.
 * @param {string} id
 * @param {{ slide?: number, path: string, value: string }[]} edits  text edits, as the editor runtime reports them
 * @param {{ slide?: number, path: string, src: string, alt?: string, kind?: string }[]} images  replaced images
 */
export async function saveEdits(id, edits = [], images = []) {
  const asset = await find(id);
  const input = structuredClone(asset.input);
  const isDeck = Array.isArray(input.slides);
  const base = (slide) => (isDeck ? ['slides', slide ?? 0, 'slots'] : ['slots']);
  const changes = [];
  for (const e of edits) {
    const path = [...base(e.slide), ...toPath(e.path)];
    const before = getAt(input, path);
    if (before === e.value) continue;
    setAt(input, path, e.value);
    changes.push({ slide: isDeck ? (e.slide ?? 0) + 1 : null, path: e.path, before: typeof before === 'string' ? before : '', after: e.value });
  }
  for (const img of images) {
    setAt(input, [...base(img.slide), ...toPath(img.path)], { src: img.src, alt: img.alt ?? '', ...(img.kind === 'video' ? { kind: 'video' } : {}) });
    changes.push({ slide: isDeck ? (img.slide ?? 0) + 1 : null, path: img.path, before: '', after: '(new image)' });
  }
  if (!changes.length) return { ok: true, unchanged: true, asset: asset.facts };

  const version = asset.version + 1;
  const out = await generate(asset.templateId, input, { lineage: { version, parent: asset.id } });
  if (!out.ok) {
    const errors = (out.issues ?? []).filter((i) => i.level === 'error');
    return { ok: false, message: out.message ?? 'Some edits don’t fit the layout.', issues: errors.map((i) => ({ path: i.path, message: i.message })) };
  }
  const f = remember(out, { version, parent: asset.id });
  return { ok: true, asset: f, changes, input: inputForModel(out.input) };
}

/** The PDF, ready for the host to download. */
export async function exportAsset(id) {
  const asset = await find(id);
  if (asset.facts && !asset.facts.exportable) throw new Error(asset.facts.exportNote ?? 'This asset can’t be exported.');
  if (!asset.pdf || !existsSync(asset.pdf)) throw new Error('There’s no PDF for this version. Fix any text that doesn’t fit, then save again.');
  const bytes = await readFile(asset.pdf);
  const name = `${slugify(asset.facts?.title ?? asset.id)}-${slugify(asset.facts?.format ?? 'asset')}-v${asset.version}.pdf`;
  return { name, mimeType: 'application/pdf', data: bytes.toString('base64'), path: asset.pdf, bytes: bytes.length };
}
