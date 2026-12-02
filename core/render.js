/**
 * Render: validated slots + brand-owned template → one self-contained HTML file.
 *
 * The output inlines tokens, template CSS, brand assets and the small runtime
 * scripts (auto-fit, inline editor, deck player), so the file works anywhere:
 * double-clicked from Finder, opened from the dev server, or loaded in the hub.
 *
 * Runs in Node and the browser. Callers pass in everything it needs via `env`:
 *   env.tokensCss   generated :root { --token } stylesheet
 *   env.fontHref    web-font stylesheet URL (optional)
 *   env.runtime     { chromeCss, deckCss, fitJs, editorJs, deckJs } source text
 *   env.assets      { logoSvg, images: { [id]: { src, alt } } }
 *   env.company     company name
 */
import { escapeHtml, fill } from './template-engine.js';
import { lissajousSvg } from './graphics.js';

const isEmptyValue = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0);

/** Slot values plus has_x / x_count flags and trusted brand helpers. */
function viewData(slotDefs, slots, graphic, derived, env) {
  const data = { ...slots };
  for (const [name, def] of Object.entries(slotDefs)) {
    const value = slots[name];
    data[`has_${name}`] = !isEmptyValue(value);
    if (def.type === 'list') data[`${name}_count`] = Array.isArray(value) ? value.length : 0;
    if (def.type === 'image' && value) {
      const resolved = value.option ? { ...value, src: env.assets.images?.[value.option]?.src ?? '' } : { ...value };
      resolved.is_video = resolved.kind === 'video';
      data[name] = resolved;
    }
  }
  for (const [flag, rule] of Object.entries(derived ?? {})) {
    data[flag] = (rule.anyOf ?? []).some((slot) => data[`has_${slot}`]);
  }
  data.brand = { logo: env.assets.logoSvg ?? '', company: env.company ?? '' };
  data.graphic = { mark: lissajousSvg(graphic ?? {}) };
  return data;
}

/**
 * Per-slot limits for the inline editor's live counters, keyed by slot path
 * with list positions as "*": "solution_points.*.title".
 */
export function buildLimits(slotDefs, prefix = '') {
  const out = {};
  for (const [name, def] of Object.entries(slotDefs)) {
    const key = prefix + name;
    if (def.type === 'text') {
      out[key] = { label: def.label ?? name, maxChars: def.maxChars, minChars: def.minChars, maxWords: def.maxWords, multiline: !!def.multiline };
    } else if (def.type === 'group') {
      Object.assign(out, buildLimits(def.fields, `${key}.`));
    } else if (def.type === 'list') {
      if (def.item?.type) Object.assign(out, buildLimits({ '*': def.item }, `${key}.`));
      else Object.assign(out, buildLimits(def.item ?? {}, `${key}.*.`));
    }
  }
  return out;
}

/** Wrap rendered body HTML into a complete standalone document. */
function wrapPage({ kind, templateId, title, body, css, meta, env }) {
  const gate = meta.gate ?? { draft: false, blockExport: false, triggered: [] };
  const classes = ['bb', `bb-${kind}`, gate.draft && 'bb-draft', gate.blockExport && 'bb-blocked'].filter(Boolean).join(' ');
  const blockedMsg = `Export blocked: this asset needs brand review before it can be shared. Ask in ${meta.channel ?? 'the brand channel'}.`;
  // JSON inside <script> must not contain "</": escape every "<".
  const metaJson = JSON.stringify(meta).replace(/</g, '\\u003c');
  const fonts = env.fontHref
    ? `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${escapeHtml(env.fontHref)}">`
    : '';

  return `<!doctype html>
<html lang="en" class="${classes}" data-template="${escapeHtml(templateId)}" data-mode="${escapeHtml(meta.mode ?? 'standalone')}" style="--bb-blocked-msg: ${escapeHtml(JSON.stringify(blockedMsg))}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Brand Brain">
<title>${escapeHtml(title)}</title>
${fonts}
<style id="bb-tokens">
${env.tokensCss}
</style>
<style id="bb-template">
${css}
</style>
<style id="bb-chrome">
${env.runtime.chromeCss}
${kind === 'deck' ? env.runtime.deckCss : ''}
</style>
</head>
<body>
<div class="bb-canvas">
${body}
</div>
<script type="application/json" id="bb-meta">${metaJson}</script>
<script>${env.runtime.fitJs}</script>
${kind === 'deck' ? `<script>${env.runtime.deckJs}</script>` : ''}
<script>${env.runtime.editorJs}</script>
</body>
</html>
`;
}

/**
 * Render a single-page document (one-pager).
 * @param {object} p
 * @param {object} p.template  { id, schema, html, css }
 * @param {object} p.slots     validated slots
 * @param {object} p.meta     { title, mode, gate, check, channel, fileBase, ... } embedded for the editor
 * @param {object} p.env       see top of file
 */
export function renderDocument({ template, slots, meta, env }) {
  const { schema } = template;
  const data = viewData(schema.slots, slots, schema.graphic, schema.derived, env);
  const body = fill(template.html, data, `${template.id}/template.html`);
  return wrapPage({
    kind: 'document',
    templateId: template.id,
    title: meta.title ?? schema.name,
    body,
    css: template.css,
    meta: { ...meta, kind: 'document', templateId: template.id, templateName: schema.name, limits: buildLimits(schema.slots) },
    env,
  });
}

/**
 * Render a deck: each slide uses one approved layout from templates/deck/layouts.
 * @param {object} p
 * @param {object} p.template  { id, schema, layouts: { [id]: html }, partials, css }
 * @param {object} p.deck      validated deck-level slots (title, theme, ...)
 * @param {object[]} p.slides  validated [{ layout, slots, notes }]
 */
export function renderDeck({ template, deck, slides, meta, env }) {
  const { schema } = template;
  const total = slides.length;
  const slidesHtml = slides.map((slide, i) => {
    const layout = schema.layouts[slide.layout];
    const data = viewData(layout.slots, slide.slots, layout.graphic ?? schema.graphic, layout.derived, env);
    data.deck = deck;
    data.slide = { number: i + 1, total, padded: String(i + 1).padStart(2, '0') };
    const inner = fill(template.layouts[slide.layout], data, `deck/layouts/${slide.layout}.html`, template.partials);
    const surface = layout.surface ?? 'paper';
    return `<section class="slide layout-${slide.layout} surface-${surface}" data-slide="${i}" data-layout="${slide.layout}" aria-label="Slide ${i + 1} of ${total}">
${inner}
<aside class="slide-notes" hidden>${escapeHtml(slide.notes ?? '')}</aside>
</section>`;
  }).join('\n');

  const limits = Object.fromEntries(Object.entries(schema.layouts).map(([id, l]) => [id, buildLimits(l.slots)]));
  const body = `<div class="deck theme-${escapeHtml(deck.theme ?? 'paper')}">
<div class="deck-stage">
${slidesHtml}
</div>
</div>`;

  return wrapPage({
    kind: 'deck',
    templateId: template.id,
    title: meta.title ?? deck.title ?? schema.name,
    body,
    css: template.css,
    meta: { ...meta, kind: 'deck', templateId: template.id, templateName: schema.name, limits, slideCount: total },
    env,
  });
}
