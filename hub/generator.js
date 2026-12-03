/**
 * The generator view: one layout for every template.
 *
 *   ┌ canvas bar: zoom · title · status ┐┌ inspector ───────────┐
 *   │ canvas: the live asset (iframe)    ││ actions: brief, export│
 *   │   floating: review gate, tips      ││ Brand check (score,   │
 *   │                                    ││   slot fill, issues)  │
 *   ├ slide strip (decks only) ──────────┤│ Context · Content     │
 *   └────────────────────────────────────┘└───────────────────────┘
 *
 * It runs the same core engine as the MCP server (validate → check → gates →
 * render), so an asset made here matches one made from a chat client.
 */
import { buildForm, fillStats, h, setAt, shrinkImage, syncField } from './form.js';
import { icon } from './icons.js';
import { closeMenu, hideToast, isTyping, menu, modKey, openPalette, registerCommands, section, store, toast } from './ui.js';
import { evaluateState, pageSize, renderState } from './engine.js';
import { buildCopyBrief } from '../core/brief.js';
import { allProofPoints, lookupMessaging } from '../core/messaging.js';
import { slugify } from '../core/text.js';

const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2];
const ISSUES_SHOWN = 5;
const pad2 = (n) => String(n).padStart(2, '0');
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** "solution_points[1].title" → ['solution_points', 1, 'title'] */
const parseIssuePath = (path) => path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean).map((p) => (/^\d+$/.test(p) ? Number(p) : p));

// Tiny wireframes of each deck layout, drawn as bars on a 160 x 90 slide.
// [x, y, width, height, 'box'?]: 'box' is an outlined image/column area.
const SCHEMATIC = {
  title: [[12, 44, 104, 11], [12, 59, 72, 11], [12, 76, 36, 4]],
  agenda: [[12, 12, 46, 8], [12, 32, 118, 4], [12, 43, 118, 4], [12, 54, 118, 4], [12, 65, 118, 4]],
  section: [[12, 12, 14, 8], [12, 56, 104, 12]],
  statement: [[12, 24, 136, 10], [12, 38, 112, 10], [12, 60, 64, 4]],
  stat: [[12, 14, 70, 38], [12, 60, 82, 5], [12, 70, 58, 3]],
  quote: [[12, 12, 10, 10], [12, 28, 136, 8], [12, 40, 104, 8], [12, 62, 40, 4]],
  bullets: [[12, 10, 28, 3], [12, 18, 92, 8], [12, 40, 60, 4], [12, 50, 66, 4], [12, 60, 54, 4]],
  comparison: [[12, 10, 84, 8], [12, 28, 64, 50, 'box'], [84, 28, 64, 50, 'box']],
  media: [[12, 14, 48, 8], [12, 27, 38, 4], [70, 10, 78, 70, 'box']],
  closing: [[12, 30, 108, 12], [12, 50, 70, 4], [12, 72, 48, 4]],
};
function schematic(layoutId, surface, className = '') {
  const shapes = (SCHEMATIC[layoutId] ?? [[12, 40, 100, 10]]).map(([x, y, w, hh, box]) => (box
    ? `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="2" class="s-box"/>`
    : `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="1.5" class="s-bar"/>`)).join('');
  const el = h('span', { class: `schem surf-${surface} ${className}`, 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 160 90" preserveAspectRatio="none">${shapes}</svg>`;
  return el;
}

/**
 * @param {object} template  loaded template (schema, examples, files)
 * @param {object} ctx       { brand, env, channel, standaloneEnv }
 * @returns {{ main: HTMLElement, side: HTMLElement[], cleanup: () => void }}
 */
export function generator(template, ctx) {
  const { brand, env, channel, standaloneEnv } = ctx;
  const { config } = brand;
  const { schema } = template;
  const isDeck = schema.kind === 'deck';
  const isPreview = schema.status === 'preview';
  const { W, H } = pageSize(schema); // from schema.page; decks are 1920 x 1080

  // Saved or imported state can be stale (a slot or layout renamed since) or
  // hand-edited JSON. Keep only what the schema knows, and swap an unknown
  // layout for the first approved one so slide numbers stay in step with the
  // preview (the validator drops unknown-layout slides, which shifts them).
  function normalize(raw) {
    const notes = [];
    const pick = (slots, defs) => Object.fromEntries(Object.entries(slots && typeof slots === 'object' && !Array.isArray(slots) ? slots : {}).filter(([k]) => k in defs));
    if (isDeck) {
      const ids = Object.keys(schema.layouts);
      const slides = (Array.isArray(raw?.slides) ? raw.slides : []).filter((s) => s && typeof s === 'object').map((s, i) => {
        let layout = s.layout;
        if (!schema.layouts[layout]) { notes.push(`Slide ${i + 1} used an unknown layout ("${layout}"), so it's now ${schema.layouts[ids[0]].name}.`); layout = ids[0]; }
        return { layout, slots: pick(s.slots, schema.layouts[layout].slots), notes: typeof s.notes === 'string' ? s.notes : '' };
      });
      return { state: { ...raw, deck: raw?.deck && typeof raw.deck === 'object' ? raw.deck : {}, slides: slides.length ? slides : [{ layout: ids[0], slots: {}, notes: '' }] }, notes };
    }
    return { state: { ...raw, slots: pick(raw?.slots, schema.slots) }, notes };
  }
  const saved = store.get(`state:${template.id}`);
  let state = saved ? normalize(saved).state : structuredClone(template.examples.typical?.input ?? (isDeck ? { deck: {}, slides: [{ layout: 'title', slots: {} }] } : { slots: {} }));
  let selected = 0;
  let lastEval = null;
  let fitReport = null;
  let showAllIssues = false;
  let zoom = store.get(`zoom:${template.id}`) ?? (isDeck ? 'page' : 'width');
  let scale = 1;
  const cleanups = [];

  // -------------------------------------------------------------------------
  // Canvas
  // -------------------------------------------------------------------------
  const iframe = h('iframe', { title: `${schema.name} preview`, class: 'preview-frame' });
  const frameWrap = h('div', { class: `frame-wrap ${isDeck ? 'is-deck' : 'is-doc'}` }, iframe);
  const canvas = h('div', { class: 'canvas' }, h('div', { class: 'stage' }, frameWrap));
  const gateEl = h('div', { class: 'gate-float glass', role: 'status', hidden: true });

  const zoomLabel = h('span', { class: 'zoom-label', text: '100%' });
  const zoomBtn = h('button', { type: 'button', class: 'tool-btn zoom-btn', title: 'Zoom', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => menu(zoomBtn, zoomItems()) },
    zoomLabel, icon('chevronDown', { size: 12 }));
  const titleEl = h('div', { class: 'canvas-title' });
  const chipsEl = h('div', { class: 'chips' });
  const hintsBtn = h('button', { type: 'button', class: 'tool-btn icon-only hints-btn', title: 'Tips and shortcuts', 'aria-label': 'Tips and shortcuts', onclick: () => showHints(hintsEl.hidden) }, icon('keyboard'));
  const canvasBar = h('div', { class: 'canvas-bar' },
    h('div', { class: 'tool-group' },
      h('button', { type: 'button', class: 'tool-btn icon-only', title: 'Zoom out', 'aria-label': 'Zoom out', onclick: () => stepZoom(-1) }, icon('minus')),
      zoomBtn,
      h('button', { type: 'button', class: 'tool-btn icon-only', title: 'Zoom in', 'aria-label': 'Zoom in', onclick: () => stepZoom(1) }, icon('plus'))),
    titleEl,
    h('div', { class: 'canvas-bar-end' }, chipsEl, hintsBtn));

  // Floating tips, like a trackpad cheat sheet. Shown once, then on demand.
  const HINTS = isDeck
    ? [['cursor', 'Edit text', 'Click'], ['image', 'Replace media', 'Drop a file'], ['arrows', 'Change slide', '← →'], ['grip', 'Reorder', 'Drag a slide'], ['search', 'Commands', `${modKey}K`]]
    : [['cursor', 'Edit text', 'Click'], ['image', 'Replace image', 'Drop a file'], ['maximize', 'Zoom', '− and +'], ['search', 'Commands', `${modKey}K`]];
  const hintsEl = h('div', { class: 'hints glass', role: 'note', 'aria-label': 'Tips', hidden: true },
    HINTS.map(([ic, label, how]) => h('div', { class: 'hint' }, icon(ic, { size: 18 }), h('span', { class: 'hint-label', text: label }), h('span', { class: 'hint-how', text: how }))),
    h('button', { type: 'button', class: 'hint-close', title: 'Hide tips', 'aria-label': 'Hide tips', onclick: () => showHints(false) }, icon('x', { size: 14 })));
  let hintsTimer;
  function showHints(on) {
    hintsEl.hidden = !on;
    hintsBtn.setAttribute('aria-pressed', String(on));
    clearTimeout(hintsTimer);
    if (on) hintsTimer = setTimeout(() => showHints(false), 9000);
    else store.set('hints:seen', true);
  }

  // -------------------------------------------------------------------------
  // Slide strip (decks)
  // -------------------------------------------------------------------------
  const track = h('ol', { class: 'strip-track', 'aria-label': 'Slides' });
  const stripCount = h('span', { class: 'strip-count' });
  const stripLimit = h('span', { class: 'strip-limit' });
  const addBtn = h('button', { type: 'button', class: 'tool-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => menu(addBtn, layoutItems((id) => addSlide(id)), { align: 'end' }) },
    icon('plus'), h('span', { text: 'Add slide' }));
  const strip = isDeck ? h('div', { class: 'strip' },
    h('div', { class: 'strip-bar' },
      h('div', { class: 'tool-group' },
        h('button', { type: 'button', class: 'tool-btn icon-only', title: 'Previous slide (←)', 'aria-label': 'Previous slide', onclick: () => stepSlide(-1) }, icon('chevronLeft')),
        h('button', { type: 'button', class: 'tool-btn icon-only', title: 'Next slide (→)', 'aria-label': 'Next slide', onclick: () => stepSlide(1) }, icon('chevronRight'))),
      stripCount,
      h('span', { class: 'sep' }),
      h('button', { type: 'button', class: 'tool-btn', title: 'Present in a new tab (P)', onclick: present }, icon('play', { size: 14 }), h('span', { text: 'Present' })),
      h('span', { class: 'grow' }),
      stripLimit,
      addBtn),
    track) : null;

  // -------------------------------------------------------------------------
  // Inspector
  // -------------------------------------------------------------------------
  const exportBtn = h('button', { type: 'button', class: 'btn is-primary', onclick: exportPdf });
  const inspActions = h('div', { class: 'insp-actions' },
    h('button', { type: 'button', class: 'btn', title: 'Copy a brief for any AI chat, then paste its JSON back with Import', onclick: copyBrief }, icon('sparkles'), h('span', { text: 'Copy AI brief' })),
    h('span', { class: 'grow' }),
    h('button', { type: 'button', class: 'btn icon-only', title: 'Import JSON from an AI chat', 'aria-label': 'Import JSON', onclick: openImport }, icon('clipboard')),
    h('button', { type: 'button', class: 'btn icon-only', title: 'Download an editable HTML file', 'aria-label': 'Download HTML', onclick: downloadHtml }, icon('download')),
    exportBtn);

  const checkBody = h('div', { class: 'check' });
  const contextBody = h('div', { class: 'form-body' });
  const deckBody = h('div', { class: 'form-body' });
  const contentBody = h('div', { class: 'form-body' });
  const checkSec = section('check', 'Brand check', checkBody);
  const contextSec = section('context', 'Context', contextBody);
  const deckSec = isDeck ? section('deck', 'Deck', deckBody) : null;
  const contentSec = section(isDeck ? 'slide' : 'content', isDeck ? 'Slide' : 'Content', contentBody);
  const inspector = h('aside', { class: 'inspector', 'aria-label': `${schema.name} settings` },
    inspActions, h('div', { class: 'insp-scroll' }, checkSec, contextSec, deckSec, contentSec));

  const main = h('section', { class: `gen${isDeck ? ' is-deck' : ''}` },
    h('div', { class: 'canvas-col' }, canvasBar, h('div', { class: 'canvas-wrap' }, canvas, gateEl, hintsEl), strip),
    inspector);

  // -------------------------------------------------------------------------
  // Sidebar sections: samples (and layouts for decks)
  // -------------------------------------------------------------------------
  const SAMPLE_ICONS = { typical: 'check', long: 'notes', short: 'minus', empty: 'doc', overflow: 'alert', gated: 'lock' };
  const SAMPLE_ORDER = ['typical', 'short', 'long', 'empty', 'overflow', 'gated'];
  const rank = (name) => (SAMPLE_ORDER.includes(name) ? SAMPLE_ORDER.indexOf(name) : SAMPLE_ORDER.length);
  const sampleNames = Object.keys(template.examples).sort((a, b) => rank(a) - rank(b));
  const samples = section(`samples-${template.id}`, 'Samples', h('div', { class: 'side-list' },
    sampleNames.map((name) => [name, template.examples[name]]).map(([name, ex]) => h('button', { type: 'button', class: 'side-row', title: ex.description, onclick: () => loadSample(name) },
      h('span', { class: 'tile' }, icon(SAMPLE_ICONS[name] ?? 'doc')),
      h('span', { class: 'side-text' }, h('span', { class: 'side-name', text: capitalize(name) }), h('span', { class: 'side-sub', text: ex.description.split('. ')[0].replace(/\.$/, '') }))))),
    { meta: String(Object.keys(template.examples).length) });
  const side = [samples];
  if (isDeck) {
    side.push(section('layouts', 'Layouts', h('div', { class: 'layout-grid' },
      Object.entries(schema.layouts).map(([id, l]) => h('button', { type: 'button', class: 'layout-tile', title: `Add a ${l.name.toLowerCase()} slide after the current one. Use when: ${l.useWhen ?? ''}`, onclick: () => addSlide(id) },
        schematic(id, surfaceOf(id)), h('span', { class: 'layout-name', text: l.name })))),
    { meta: String(Object.keys(schema.layouts).length) }));
  }

  // -------------------------------------------------------------------------
  // Forms
  // -------------------------------------------------------------------------
  function onChange(path, value, { structural } = {}) {
    setAt(state, path, value);
    if (structural) buildFormUi();
    schedule();
  }

  function contextFields() {
    const m = brand.messaging;
    const select = (key, label, options) => h('div', { class: 'row-field' },
      h('label', { class: 'label', for: `ctx-${key}`, text: label }),
      h('select', { id: `ctx-${key}`, onchange: (e) => onChange([key], e.target.value || undefined) },
        h('option', { value: '', text: 'Any' }),
        Object.entries(options).map(([id, v]) => h('option', { value: id, text: v.name, selected: state[key] && (state[key] === id || lookupMessaging(m, { [key]: state[key] })[key]?.id === id) }))));
    const purpose = h('input', { id: 'ctx-purpose', value: state.purpose ?? '', placeholder: 'e.g. Follow-up after a discovery call', oninput: (e) => onChange(['purpose'], e.target.value) });
    return [
      h('div', { class: 'field' }, h('div', { class: 'field-head' }, h('label', { class: 'label', for: 'ctx-purpose', text: 'Purpose' })), purpose,
        h('p', { class: 'help', text: 'Review gates read this. Events, launches and pricing need brand review.' })),
      select('product', 'Product', m.products), select('persona', 'Persona', m.personas), select('industry', 'Industry', m.industries),
    ];
  }

  function buildFormUi() {
    contextBody.replaceChildren(...contextFields());
    contentBody.replaceChildren();
    if (!isDeck) {
      buildForm(contentBody, schema.slots, { state, base: ['slots'], images: brand.images, onChange });
      return;
    }
    state.deck ??= {};
    state.slides ??= [];
    selected = Math.min(selected, Math.max(0, state.slides.length - 1));
    deckBody.replaceChildren();
    buildForm(deckBody, schema.deckSlots, { state, base: ['deck'], images: brand.images, onChange });
    renderStrip();

    const slide = state.slides[selected];
    if (!slide) return;
    const layout = schema.layouts[slide.layout];
    contentSec.setTitle(`Slide ${selected + 1}`);
    contentSec.setMeta(layout?.name ?? slide.layout);
    const layoutBtn = h('button', {
      type: 'button', id: 'slide-layout', class: 'select-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false',
      onclick: () => menu(layoutBtn, layoutItems((id) => changeLayout(id), slide.layout)),
    }, schematic(slide.layout, surfaceOf(slide.layout), 'is-mini'), h('span', { class: 'grow', text: layout?.name ?? slide.layout }), icon('chevronDown', { size: 14 }));
    contentBody.append(h('div', { class: 'field' },
      h('div', { class: 'field-head' }, h('label', { class: 'label', for: 'slide-layout', text: 'Layout' })),
      layoutBtn,
      h('p', { class: 'help', text: `Use when: ${layout?.useWhen ?? ''}` })));
    if (layout) buildForm(contentBody, layout.slots, { state, base: ['slides', selected, 'slots'], images: brand.images, onChange });
    buildForm(contentBody, { notes: { type: 'text', label: 'Speaker notes', multiline: true, maxChars: schema.deckRules.maxNotesChars, help: 'What the presenter says. Put detail here, not on the slide.' } },
      { state, base: ['slides', selected], images: brand.images, onChange });
  }

  // -------------------------------------------------------------------------
  // Deck: slides
  // -------------------------------------------------------------------------
  function surfaceOf(layoutId) {
    const surface = schema.layouts?.[layoutId]?.surface ?? 'paper';
    return surface === 'paper' && state.deck?.theme === 'ink' ? 'ink' : surface;
  }
  function layoutItems(run, current) {
    return Object.entries(schema.layouts).map(([id, l]) => ({ label: l.name, icon: schematic(id, surfaceOf(id), 'is-mini'), active: id === current, run: () => run(id) }));
  }
  // The words a thumbnail shows: the slide's headline slot if it has one.
  const HEADLINE_SLOTS = ['title', 'statement', 'value', 'quote', 'number'];
  function firstText(slide) {
    const slots = slide.slots ?? {};
    const key = HEADLINE_SLOTS.find((k) => typeof slots[k] === 'string' && slots[k].trim());
    return key ? slots[key] : Object.values(slots).find((v) => typeof v === 'string' && v.trim()) ?? '';
  }
  function issuesBySlide() {
    const out = {};
    for (const i of lastEval?.check.issues ?? []) {
      const m = /^slides\[(\d+)\]/.exec(i.path);
      if (!m) continue;
      const n = Number(m[1]);
      out[n] ??= { error: 0, warning: 0 };
      if (i.level in out[n]) out[n][i.level] += 1;
    }
    return out;
  }

  let dragFrom = null;
  function renderStrip() {
    if (!isDeck) return;
    const marks = issuesBySlide();
    track.replaceChildren();
    state.slides.forEach((slide, i) => {
      const layout = schema.layouts[slide.layout];
      const mark = marks[i]?.error ? 'is-error' : marks[i]?.warning ? 'is-warning' : '';
      const li = h('li', { class: `thumb${i === selected ? ' is-on' : ''}`, draggable: 'true' },
        h('button', {
          type: 'button', class: `thumb-card surf-${surfaceOf(slide.layout)}`, 'aria-label': `Slide ${i + 1}: ${layout?.name ?? slide.layout}`,
          'aria-current': i === selected ? 'true' : null, onclick: () => selectSlide(i),
        },
        h('span', { class: 'thumb-num', text: pad2(i + 1) }),
        mark ? h('span', { class: `thumb-mark ${mark}`, title: marks[i].error ? `${marks[i].error} to fix` : `${marks[i].warning} warning${marks[i].warning === 1 ? '' : 's'}` }) : null,
        h('span', { class: 'thumb-text', text: firstText(slide) || layout?.name || '' })),
        h('span', { class: 'thumb-label', text: layout?.name ?? slide.layout }),
        state.slides.length > 1 ? h('button', { type: 'button', class: 'thumb-del', title: 'Delete slide', 'aria-label': `Delete slide ${i + 1}`, onclick: () => removeSlide(i) }, icon('x', { size: 12 })) : null);
      li.addEventListener('dragstart', (e) => { dragFrom = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('application/x-brand-brain-slide', String(i)); li.classList.add('is-dragging'); });
      li.addEventListener('dragend', () => { dragFrom = null; track.querySelectorAll('.thumb').forEach((t) => t.classList.remove('is-dragging', 'drop-before', 'drop-after')); });
      li.addEventListener('dragover', (e) => {
        if (dragFrom == null) return;
        e.preventDefault();
        const r = li.getBoundingClientRect();
        const after = e.clientX > r.left + r.width / 2;
        li.classList.toggle('drop-before', !after);
        li.classList.toggle('drop-after', after);
      });
      li.addEventListener('dragleave', () => li.classList.remove('drop-before', 'drop-after'));
      li.addEventListener('drop', (e) => {
        e.preventDefault();
        if (dragFrom == null) return;
        const r = li.getBoundingClientRect();
        moveSlideTo(dragFrom, e.clientX > r.left + r.width / 2 ? i + 1 : i);
      });
      li.addEventListener('keydown', (e) => {
        if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          e.preventDefault();
          e.stopPropagation();
          const to = e.key === 'ArrowLeft' ? i - 1 : i + 2;
          if (to >= 0 && to <= state.slides.length) { moveSlideTo(i, to); track.querySelector('.thumb.is-on .thumb-card')?.focus(); }
        }
      });
      track.append(li);
    });
    stripCount.textContent = `${pad2(selected + 1)} / ${pad2(state.slides.length)}`;
    stripLimit.textContent = `${state.slides.length} of ${schema.deckRules.maxSlides}`;
    addBtn.disabled = state.slides.length >= schema.deckRules.maxSlides;
    // Scroll the strip itself (scrollIntoView would also scroll the page on phones).
    const on = track.querySelector('.thumb.is-on');
    if (on) {
      const left = on.offsetLeft - track.offsetLeft;
      if (left < track.scrollLeft) track.scrollLeft = left - 8;
      else if (left + on.offsetWidth > track.scrollLeft + track.clientWidth) track.scrollLeft = left + on.offsetWidth - track.clientWidth + 8;
    }
  }

  function selectSlide(i, { fromPreview } = {}) {
    selected = Math.max(0, Math.min(i, state.slides.length - 1));
    buildFormUi();
    renderCheck();
    if (!fromPreview) iframe.contentWindow?.postMessage({ source: 'brand-brain-hub', type: 'goto', index: selected }, '*');
  }
  function stepSlide(by) {
    if (isDeck) selectSlide(selected + by);
  }
  function moveSlideTo(from, to) {
    const slides = state.slides;
    const [moved] = slides.splice(from, 1);
    const at = to > from ? to - 1 : to;
    slides.splice(at, 0, moved);
    selected = at;
    rebuild();
  }
  function removeSlide(i) {
    const before = structuredClone(state.slides);
    const beforeSel = selected;
    state.slides.splice(i, 1);
    if (i < selected) selected -= 1; // keep the same slide selected
    selected = Math.max(0, Math.min(selected, state.slides.length - 1));
    rebuild();
    toast(`Deleted slide ${i + 1}.`, { action: 'Undo', onAction: () => { state.slides = before; selected = beforeSel; rebuild(); } });
  }
  function addSlide(layout) {
    if (state.slides.length >= schema.deckRules.maxSlides) return toast(`Decks are limited to ${schema.deckRules.maxSlides} slides.`);
    state.slides.splice(selected + 1, 0, { layout, slots: {}, notes: '' });
    selected += 1;
    rebuild();
  }
  function changeLayout(layout) {
    const slide = state.slides[selected];
    const keep = Object.keys(schema.layouts[layout].slots);
    slide.layout = layout;
    slide.slots = Object.fromEntries(Object.entries(slide.slots ?? {}).filter(([k]) => keep.includes(k)));
    rebuild();
  }

  function loadSample(name) {
    const before = structuredClone(state);
    const beforeSel = selected;
    state = structuredClone(template.examples[name].input);
    selected = 0;
    rebuild();
    toast(`Loaded the “${capitalize(name)}” sample.`, { action: 'Undo', onAction: () => { state = before; selected = beforeSel; rebuild(); } });
  }

  // -------------------------------------------------------------------------
  // Evaluate + render
  // -------------------------------------------------------------------------
  const evaluate = () => evaluateState(template, state, brand);

  // A name for the asset: deck title, or the first naming slot the template has.
  const label = () => (isDeck
    ? (state.deck?.title || 'Untitled deck')
    : (['target_name', 'campaign', 'headline'].map((k) => state.slots?.[k]).find((v) => typeof v === 'string' && v.trim()) || 'Untitled'));

  function render(mode, renderEnvironment = env) {
    const ev = lastEval ?? evaluate();
    const meta = {
      title: label(), mode, channel, fileBase: `${template.id}-${slugify(label())}`, purpose: state.purpose ?? '',
      generatedAt: new Date().toISOString(), gate: ev.gate, check: { score: ev.check.score, pass: ev.check.pass, issues: ev.check.issues },
    };
    return renderState(template, ev, meta, renderEnvironment);
  }

  let timer;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(refresh, 220);
  }
  let saveWarned = false;
  let previewStale = false; // inline edits update the page in place, not from a fresh render
  let savedJson = JSON.stringify(state); // what's on disk, so "last edited" only moves on a real change
  function save() {
    const ok = store.set(`state:${template.id}`, state);
    const json = ok ? JSON.stringify(state) : savedJson;
    if (json !== savedJson) { savedJson = json; store.set(`state-at:${template.id}`, new Date().toISOString()); } // My assets sorts by this
    if (ok || saveWarned) return;
    saveWarned = true;
    toast('This browser couldn’t save your changes (storage is full, usually from a large image). Download the HTML to keep them.', { timeout: 9000 });
  }
  function refresh({ preview = true } = {}) {
    lastEval = evaluate();
    save();
    showStatus();
    if (!preview) { previewStale = true; return; }
    try {
      fitReport = null;
      previewStale = false;
      iframe.srcdoc = render('hub');
    } catch (error) {
      toast(`Couldn't render the preview: ${error.message}`);
    }
  }
  iframe.addEventListener('load', () => {
    if (isDeck) iframe.contentWindow.postMessage({ source: 'brand-brain-hub', type: 'goto', index: selected }, '*');
  });
  function rebuild() {
    buildFormUi();
    refresh();
  }

  // -------------------------------------------------------------------------
  // Status: canvas chips, gate notice, export button, brand check, strip marks
  // -------------------------------------------------------------------------
  const chip = (cls, text, title) => h('span', { class: `chip ${cls}`, title }, h('span', { class: 'dot' }), text);

  function showStatus() {
    const ev = lastEval;
    titleEl.replaceChildren(h('span', { class: 'canvas-name', text: label() }), h('span', { class: 'canvas-kind', text: schema.name }));
    chipsEl.replaceChildren(...[
      isPreview ? chip('is-warning', 'Preview template', 'Not approved by the brand team yet. Fine for trying things out; don’t share outside Amplitude.') : null,
      fitReport ? chip(fitReport.ok ? 'is-ok' : 'is-error', fitReport.ok ? 'Fits' : 'Overflow') : chip('', 'Checking fit'),
      ev.errors.length ? chip('is-error', `${ev.errors.length} to fix`) : null,
      ev.gate.draft ? chip('is-draft', ev.gate.blockExport ? 'Draft · export blocked' : 'Draft') : null,
    ].filter(Boolean));

    gateEl.hidden = !ev.gate.triggered.length;
    gateEl.replaceChildren(icon('alert', { size: 15 }), h('span', {},
      ...ev.gate.triggered.flatMap((g, n) => [n ? ' · ' : '', h('strong', { text: g.label }), ` needs brand review`]),
      ev.gate.blockExport ? h('span', { class: 'muted', text: ` · export blocked, ask in ${channel}` }) : h('span', { class: 'muted', text: ' · draft watermark' })));

    const reason = blockedReason();
    exportBtn.classList.toggle('is-blocked', !!reason);
    exportBtn.title = reason ?? 'Export PDF (in the print dialog, choose Save as PDF)';
    exportBtn.replaceChildren(icon(reason ? 'lock' : 'export'), h('span', { text: 'Export' }));

    renderCheck();
    renderStrip();
  }

  function renderCheck() {
    const ev = lastEval;
    if (!ev) return;
    const overflow = fitReport && !fitReport.ok ? fitReport.overflowing : [];
    const toFix = ev.errors.length + overflow.length;
    const pass = ev.check.pass && !overflow.length;
    const status = toFix ? `${toFix} to fix` : pass ? 'On brand' : `Below the pass mark (${config.checker?.passScore ?? 80})`;
    checkSec.setMeta(`${ev.check.score}`);

    // Slot fill: one bar per text slot, height = how full it is.
    const stats = isDeck
      ? fillStats(schema.layouts[state.slides[selected]?.layout]?.slots, state.slides[selected]?.slots, ['slides', selected, 'slots'])
      : fillStats(schema.slots, state.slots, ['slots']);
    const near = stats.filter((s) => s.len <= s.max && s.len / s.max > 0.9).length;
    const over = stats.filter((s) => s.len > s.max).length;
    const bars = stats.map((s) => {
      const ratio = s.len / s.max;
      const cls = s.len > s.max ? 'is-over' : (s.len && s.len < s.min) || (!s.len && s.required) ? 'is-under' : !s.len ? 'is-empty' : ratio > 0.9 ? 'is-near' : '';
      return h('button', {
        type: 'button', class: `bar ${cls}`, style: `--h: ${Math.round(Math.min(1.15, ratio) / 1.15 * 100)}%`,
        title: `${s.label}: ${s.len}/${s.max} characters`, 'aria-label': `${s.label}, ${s.len} of ${s.max} characters`, onclick: () => focusPath(s.path),
      });
    });

    const list = h('ul', { class: 'issues' });
    if (isPreview) {
      list.append(h('li', { class: 'issue is-warning' }, h('span', { class: 'dot' }),
        h('div', {}, h('p', {}, h('strong', { text: 'Preview template.' }), ' The brand team hasn’t approved this layout yet.'),
          h('p', { class: 'issue-fix', text: `Fine for trying ideas. Don’t share it outside Amplitude; ask in ${channel} for a final version.` }))));
    }
    for (const g of ev.gate.triggered) {
      list.append(h('li', { class: 'issue is-gate' }, h('span', { class: 'dot' }),
        h('div', {}, h('p', {}, h('strong', { text: g.label }), ` ${g.message}`), h('p', { class: 'issue-path', text: `matched “${g.keyword}”` }))));
    }
    for (const o of overflow) {
      list.append(h('li', { class: 'issue is-error' }, h('span', { class: 'dot' }), h('div', {}, h('p', { text: `${o.region}: ${o.reason}.` }), h('p', { class: 'issue-fix', text: 'Shorten the text.' }))));
    }
    const issues = ev.check.issues;
    (showAllIssues ? issues : issues.slice(0, ISSUES_SHOWN)).forEach((i) => {
      list.append(h('li', { class: `issue is-${i.level}` },
        h('button', { type: 'button', class: 'issue-btn', onclick: () => focusIssue(i.path), title: 'Show this field' },
          h('span', { class: 'dot' }),
          h('div', {}, h('p', { text: i.message }), i.fix ? h('p', { class: 'issue-fix', text: i.fix }) : null, h('p', { class: 'issue-path', text: i.path })))));
    });
    if (!issues.length && !overflow.length && !ev.gate.triggered.length && !isPreview) list.append(h('li', { class: 'issue is-ok' }, icon('check', { size: 14 }), h('p', { text: 'No issues. On brand.' })));
    const more = issues.length > ISSUES_SHOWN
      ? h('button', { type: 'button', class: 'more-btn', onclick: () => { showAllIssues = !showAllIssues; renderCheck(); }, text: showAllIssues ? 'Show fewer' : `Show all ${issues.length}` })
      : null;

    checkBody.replaceChildren(...[
      h('div', { class: 'score-row' },
        h('div', { class: 'score' }, h('span', { class: 'score-num', text: String(ev.check.score) }), h('span', { class: 'score-of', text: '/100' })),
        h('div', { class: `score-status ${toFix ? 'is-error' : pass ? 'is-ok' : 'is-warning'}` }, h('span', { class: 'dot' }), status)),
      h('div', { class: 'meter', role: 'img', 'aria-label': `Score ${ev.check.score} of 100` },
        h('span', { class: `meter-fill ${toFix ? 'is-error' : pass ? '' : 'is-warning'}`, style: `--v: ${ev.check.score}%` }),
        h('span', { class: 'meter-mark', style: `--v: ${config.checker?.passScore ?? 80}%`, title: 'Pass mark' })),
      stats.length ? h('div', { class: 'hist-wrap' },
        h('div', { class: 'hist' }, bars, h('span', { class: 'hist-limit', title: 'Limit' })),
        h('p', { class: 'hist-legend' }, h('span', { text: isDeck ? `Slide ${selected + 1} · slot fill` : 'Slot fill' }),
          h('span', { text: [`${stats.length} slots`, near ? `${near} near limit` : null, over ? `${over} over` : null].filter(Boolean).join(' · ') }))) : null,
      list, more].filter(Boolean));
  }

  function focusPath(target) {
    const find = () => [...inspector.querySelectorAll('[data-path]')].find((el) => el.dataset.path === JSON.stringify(target));
    let input = find();
    if (!input && isDeck && target[0] === 'slides' && target[1] !== selected) {
      selectSlide(target[1]);
      input = find();
    }
    if (!input) return;
    input.closest('.sec')?.open?.();
    contentSec.open();
    input.focus({ preventScroll: true });
    input.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  function focusIssue(path) {
    const parts = parseIssuePath(path);
    if (isDeck && parts[0] === 'slides' && typeof parts[1] === 'number') focusPath(['slides', parts[1], 'slots', ...parts.slice(2)]);
    else if (isDeck && parts[0] === 'deck') { deckSec.open(); focusPath(parts); }
    else focusPath(['slots', ...parts]);
  }

  // -------------------------------------------------------------------------
  // Messages from the preview (inline edits, fit results, slide changes)
  // -------------------------------------------------------------------------
  function onMessage(e) {
    if (e.source !== iframe.contentWindow || e.data?.source !== 'brand-brain') return;
    const msg = e.data;
    const base = isDeck ? ['slides', msg.slide ?? selected, 'slots'] : ['slots'];
    if (msg.type === 'edit') {
      const path = [...base, ...msg.path.split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p))];
      setAt(state, path, msg.value);
      syncField(inspector, path, msg.value);
      clearTimeout(timer);
      timer = setTimeout(() => refresh({ preview: false }), 250);
    } else if (msg.type === 'image') {
      shrinkImage(msg.src).then((src) => {
        setAt(state, [...base, msg.path], { src, alt: msg.alt, ...(msg.kind === 'video' ? { kind: 'video' } : {}) });
        buildFormUi();
        refresh(); // re-render, so every place that shows this image updates
      });
    } else if (msg.type === 'fit') {
      fitReport = msg.report;
      showStatus();
    } else if (msg.type === 'slide' && isDeck && msg.index !== selected) {
      selectSlide(msg.index, { fromPreview: true });
    } else if (msg.type === 'shortcut' && msg.key === 'k') {
      openPalette();
    }
  }
  window.addEventListener('message', onMessage);
  cleanups.push(() => window.removeEventListener('message', onMessage));

  function onKey(e) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target) || document.querySelector('.pal-backdrop, dialog[open]')) return;
    if (isDeck && (e.key === 'ArrowRight' || e.key === 'PageDown')) { e.preventDefault(); stepSlide(1); }
    else if (isDeck && (e.key === 'ArrowLeft' || e.key === 'PageUp')) { e.preventDefault(); stepSlide(-1); }
    else if (isDeck && e.key.toLowerCase() === 'p') { e.preventDefault(); present(); }
  }
  window.addEventListener('keydown', onKey);
  cleanups.push(() => window.removeEventListener('keydown', onKey));

  // -------------------------------------------------------------------------
  // Zoom
  // -------------------------------------------------------------------------
  const PAD = 40;
  function fitScale(kind) {
    const cw = Math.max(100, canvas.clientWidth - PAD * 2);
    const ch = Math.max(100, canvas.clientHeight - PAD * 2);
    return kind === 'width' ? Math.min(cw / W, isDeck ? 1 : 1.25) : Math.min(cw / W, ch / H, isDeck ? 1 : 1.25);
  }
  function applyZoom() {
    scale = typeof zoom === 'number' ? zoom : fitScale(zoom);
    iframe.style.width = `${W}px`;
    iframe.style.height = `${H}px`;
    iframe.style.transform = `scale(${scale})`;
    frameWrap.style.width = `${Math.round(W * scale)}px`;
    frameWrap.style.height = `${Math.round(H * scale)}px`;
    zoomLabel.textContent = `${Math.round(scale * 100)}%`;
  }
  function setZoom(z) {
    zoom = z;
    store.set(`zoom:${template.id}`, z);
    applyZoom();
  }
  function stepZoom(dir) {
    const next = dir > 0 ? ZOOM_STEPS.find((s) => s > scale + 0.01) : [...ZOOM_STEPS].reverse().find((s) => s < scale - 0.01);
    if (next) setZoom(next);
  }
  function zoomItems() {
    return [
      { label: 'Fit page', icon: 'maximize', active: zoom === 'page', run: () => setZoom('page') },
      { label: 'Fit width', icon: 'arrows', active: zoom === 'width', run: () => setZoom('width') },
      { heading: 'Zoom' },
      ...[0.5, 0.75, 1, 1.5].map((z) => ({ label: `${z * 100}%`, active: zoom === z, run: () => setZoom(z) })),
    ];
  }
  const ro = new ResizeObserver(applyZoom);
  ro.observe(canvas);
  cleanups.push(() => ro.disconnect());

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------
  function blockedReason() {
    const ev = lastEval;
    if (ev.gate.blockExport) return `Export is blocked until the brand team reviews this. Ask in ${channel}.`;
    if (ev.errors.length) return `Fix ${ev.errors.length} issue${ev.errors.length === 1 ? '' : 's'} in the brand check first.`;
    if (fitReport && !fitReport.ok) return 'Some text overflows its box. Shorten it first.';
    return null;
  }
  function exportPdf() {
    const reason = blockedReason();
    if (reason) { checkSec.open(); return toast(reason); }
    toast('In the print dialog, choose “Save as PDF”.');
    if (!previewStale) return iframe.contentWindow.print();
    // Inline edits haven't been through a fresh render, so the page could be
    // missing a DRAFT mark the edits triggered. Render, then print.
    clearTimeout(timer);
    iframe.addEventListener('load', () => setTimeout(() => iframe.contentWindow.print(), 300), { once: true });
    refresh();
  }
  function download(name, text, type = 'text/html') {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.append(a);
    a.click();
    a.remove();
  }
  async function downloadHtml() {
    const html = render('standalone', await standaloneEnv());
    download(`${template.id}-${slugify(label())}.html`, html);
    toast('Downloaded an editable HTML file. It opens in any browser.');
  }
  async function present() {
    const html = render('standalone', await standaloneEnv());
    window.open(URL.createObjectURL(new Blob([html], { type: 'text/html' })), '_blank');
  }
  async function copyBrief() {
    const brief = buildCopyBrief({
      template,
      messaging: lookupMessaging(brand.messaging, { product: state.product, persona: state.persona, industry: state.industry }),
      proofPoints: allProofPoints(brand.messaging),
      rules: brand.rules, voice: brand.voice, images: brand.images, config,
      example: template.examples.typical?.input,
      target: isDeck ? state.deck?.title : state.slots?.target_name,
    }) + '\n\n---\nNot using the Brand Brain MCP? Reply with ONLY a JSON object shaped like the example call above (no commentary), so it can be pasted into the Brand Brain hub with Import JSON.';
    try {
      await navigator.clipboard.writeText(brief);
      toast('Brief copied. Paste it into any AI chat, then bring the JSON back with Import.');
    } catch {
      download(`${template.id}-copy-brief.md`, brief, 'text/markdown');
      toast('Clipboard unavailable, so the brief was downloaded instead.');
    }
  }
  function openImport() {
    const area = h('textarea', { rows: 14, spellcheck: 'false', placeholder: isDeck ? '{ "deck": { "title": "…" }, "slides": [ … ] }' : '{ "purpose": "…", "slots": { "headline": "…" } }' });
    const error = h('p', { class: 'error', hidden: true });
    const dialog = h('dialog', { class: 'dialog glass' },
      h('h2', { text: 'Import JSON from an AI chat' }),
      h('p', { class: 'muted', text: `Paste the JSON the AI returned (the arguments for ${schema.tool.name}).` }),
      area, error,
      h('div', { class: 'row end' },
        h('button', { type: 'button', class: 'btn', onclick: () => dialog.close(), text: 'Cancel' }),
        h('button', { type: 'button', class: 'btn is-primary', text: 'Import', onclick: () => {
          try {
            const raw = area.value.trim().replace(/^```(json)?|```$/g, '');
            let data = JSON.parse(raw);
            data = data.input ?? data.arguments ?? data;
            if (!data || typeof data !== 'object') throw new Error('Expected a JSON object.');
            if (isDeck && (!Array.isArray(data.slides) || !data.slides.length)) throw new Error('Expected a "slides" list with at least one slide.');
            if (isDeck && data.slides.some((s) => !s || typeof s !== 'object' || typeof s.layout !== 'string')) throw new Error('Every slide needs a "layout" name and a "slots" object.');
            if (!isDeck && (!data.slots || typeof data.slots !== 'object' || Array.isArray(data.slots))) throw new Error('Expected a "slots" object.');
            const before = structuredClone(state);
            const { state: clean, notes: fixes } = normalize(data);
            const dropped = isDeck ? [] : Object.keys(data.slots).filter((k) => !(k in clean.slots));
            state = clean;
            selected = 0;
            dialog.close();
            rebuild();
            const extra = [...fixes, dropped.length ? `Ignored unknown field${dropped.length === 1 ? '' : 's'}: ${dropped.join(', ')}.` : ''].filter(Boolean).join(' ');
            toast(`Imported. ${extra || 'Check the brand check in the inspector.'}`, { action: 'Undo', onAction: () => { state = before; rebuild(); }, timeout: extra ? 8000 : 4500 });
          } catch (err) {
            error.hidden = false;
            error.textContent = `Couldn't read that: ${err.message}`;
          }
        } })));
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
  }

  // -------------------------------------------------------------------------
  // Commands for the ⌘K palette
  // -------------------------------------------------------------------------
  cleanups.push(registerCommands(() => [
    { group: schema.name, label: 'Export PDF', icon: 'export', run: exportPdf },
    { group: schema.name, label: 'Copy AI brief', icon: 'sparkles', keywords: 'prompt chatgpt claude', run: copyBrief },
    { group: schema.name, label: 'Import JSON from an AI chat', icon: 'clipboard', run: openImport },
    { group: schema.name, label: 'Download editable HTML', icon: 'download', run: downloadHtml },
    isDeck ? { group: schema.name, label: 'Present', icon: 'play', hint: 'P', run: present } : null,
    ...(isDeck ? Object.entries(schema.layouts).map(([id, l]) => ({ group: 'Add slide', label: `Add slide: ${l.name}`, icon: 'plus', keywords: l.useWhen, run: () => addSlide(id) })) : []),
    ...sampleNames.map((name) => [name, template.examples[name]]).map(([name, ex]) => ({ group: 'Samples', label: `Load sample: ${capitalize(name)}`, icon: SAMPLE_ICONS[name] ?? 'doc', keywords: ex.description, run: () => loadSample(name) })),
    { group: 'View', label: 'Zoom to fit page', icon: 'maximize', run: () => setZoom('page') },
    { group: 'View', label: 'Zoom to fit width', icon: 'arrows', run: () => setZoom('width') },
    { group: 'View', label: 'Zoom to 100%', icon: 'search', run: () => setZoom(1) },
    { group: 'View', label: 'Show tips', icon: 'keyboard', run: () => showHints(true) },
  ].filter(Boolean)));

  // Leaving the view (or the page) must not lose an edit still waiting on the
  // debounce, and an Undo toast must not act on a view that's gone.
  const flush = () => { if (timer) { clearTimeout(timer); timer = null; save(); } };
  window.addEventListener('pagehide', flush);
  cleanups.push(() => { flush(); window.removeEventListener('pagehide', flush); clearTimeout(hintsTimer); hideToast(); closeMenu(); });

  buildFormUi();
  refresh();
  requestAnimationFrame(applyZoom);
  if (!store.get('hints:seen') && !matchMedia('(max-width: 767px)').matches) hintsTimer = setTimeout(() => showHints(true), 600);

  return { main, side, cleanup: () => cleanups.forEach((fn) => fn()) };
}
