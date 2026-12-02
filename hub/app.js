/**
 * Brand Brain hub: build, check and export brand assets in the browser.
 *
 * Static on purpose: it runs on GitHub Pages or `npm run dev` with no server.
 * It uses the same core engine and template files as the MCP server.
 *
 *   app.js        shell (top bar, sidebar), routing, coming-soon and guidelines views
 *   generator.js  the editor for any template (canvas, inspector, slide strip)
 *   gallery.js    every asset made with Brand Brain, and who made it (sample data for now)
 *   engine.js     validate → check → gates → render, shared by generator and gallery
 *   form.js       inspector fields built from a template's schema.json
 *   ui.js         toasts, sections, menus, ⌘K command palette
 *   icons.js      line icons
 *
 * Routes: #one-pager  #deck  #social  #ads  #templates  #web  #gallery  #guidelines
 */
import { loadBrand, loadGallery, loadTemplate, renderEnv } from './loader.js';
import { h } from './form.js';
import { icon } from './icons.js';
import { markdown } from './md.js';
import { generator } from './generator.js';
import { gallery } from './gallery.js';
import { closeMenu, kbd, modKey, openPalette, registerCommands, section, store, toast } from './ui.js';
import { flattenTokens, resolveLiteral } from '../core/tokens.js';

const app = document.getElementById('app');
const brand = await loadBrand().catch((error) => {
  app.replaceChildren(h('div', { class: 'fatal' }, h('h2', { text: 'The hub couldn’t load its brand files.' }), h('p', { text: error.message }),
    h('p', { text: 'Open it through a web server (npm run dev, or GitHub Pages), not by double-clicking the file.' })));
  throw error;
});
const env = renderEnv(brand);
const { config } = brand;
const channel = config.brandHelpChannel;

// Each asset type points at a template folder. If the folder is missing (or
// its schema says "planned"), the hub shows a coming-soon page instead.
const TABS = [
  { id: 'one-pager', label: 'One-pager', icon: 'doc', template: 'one-pager', sub: 'Letter · customer-ready' },
  { id: 'deck', label: 'Deck', icon: 'deck', template: 'deck', sub: '16:9 · speaker notes' },
  { id: 'social', label: 'Social card', icon: 'image', template: 'social-card', soon: 'social-card', sub: '1080 × 1080' },
  { id: 'ads', label: 'Ad set', icon: 'megaphone', template: 'ad-set', soon: 'ad-set', sub: '5 sizes, one input' },
  { id: 'templates', label: 'Flyer', icon: 'layout', template: 'flyer', soon: 'general', sub: 'Letter · print' },
  { id: 'web', label: 'Web page', icon: 'globe', template: 'web-page', soon: 'web-page', sub: 'Landing page draft' },
];
const USABLE = new Set(['available', 'preview']);
const entryFor = (tab) => brand.manifest.templates.find((t) => t.id === tab.template && USABLE.has(t.status));
const GUIDE = [
  ['color', 'Color', 'palette'], ['type', 'Type', 'type'], ['voice', 'Voice and tone', 'quote'], ['rules', 'Writing rules', 'check'],
  ['messaging', 'Messaging', 'notes'], ['gates', 'Review gates', 'shield'], ['templates', 'Templates', 'layout'],
];

// Approved images as data URIs, for downloaded/presented files that leave the hub.
let inlinedEnv;
async function standaloneEnv() {
  if (inlinedEnv) return inlinedEnv;
  const images = {};
  await Promise.all(brand.images.map(async (img) => {
    const blob = await (await fetch(img.src)).blob();
    images[img.id] = { alt: img.alt, src: await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(blob); }) };
  }));
  inlinedEnv = { ...env, assets: { ...env.assets, images } };
  return inlinedEnv;
}

// ---------------------------------------------------------------------------
// Shell: top bar, sidebar, workspace
// ---------------------------------------------------------------------------
const narrow = window.matchMedia('(max-width: 1199px)');
function toggleSide() {
  if (narrow.matches) {
    appEl.classList.toggle('side-open');
  } else {
    appEl.classList.toggle('side-collapsed');
    store.set('side:collapsed', appEl.classList.contains('side-collapsed'));
  }
}

const logo = h('span', { class: 'brand-logo', 'aria-hidden': 'true' });
logo.innerHTML = brand.logoSvg;
const crumb = h('span', { class: 'crumb' });
const modeCreate = h('a', { class: 'seg-item', href: '#one-pager' }, 'Create');
const modeGuide = h('a', { class: 'seg-item', href: '#guidelines' }, 'Guidelines');
const modeGallery = h('a', { class: 'seg-item', href: '#gallery' }, 'Gallery');
const protoDismissed = store.get('proto:dismissed');
const protoPill = protoDismissed ? null : h('div', { class: 'proto-pill', title: `Placeholder tokens and SAMPLE messaging. Not for external use yet. Questions: ${channel}.` },
  h('span', { text: 'Prototype · sample data' }),
  h('button', { type: 'button', class: 'pill-x', 'aria-label': 'Dismiss', onclick: (e) => { e.currentTarget.parentElement.remove(); store.set('proto:dismissed', true); } }, icon('x', { size: 12 })));

const topbar = h('header', { class: 'topbar' },
  h('div', { class: 'tb-start' },
    h('button', { type: 'button', class: 'tool-btn icon-only', title: 'Toggle sidebar', 'aria-label': 'Toggle sidebar', onclick: toggleSide }, icon('sidebar')),
    h('a', { class: 'brand', href: '#one-pager' }, logo, h('span', { class: 'brand-sep', 'aria-hidden': 'true' }), h('span', { class: 'brand-name', text: 'Brand Brain' })),
    crumb),
  h('nav', { class: 'segmented tb-modes', 'aria-label': 'Mode' },
    modeCreate, modeGallery, modeGuide),
  h('div', { class: 'tb-end' },
    h('button', { type: 'button', class: 'search-btn', onclick: openPalette, title: 'Search commands' }, icon('search', { size: 14 }), h('span', { class: 'search-label', text: 'Commands' }), kbd(`${modKey}K`)),
    protoPill));

const sideRows = TABS.map((t) => {
  const entry = entryFor(t);
  const planned = config.comingSoon.find((c) => c.id === t.soon);
  const sub = entry
    ? `${t.sub} · ${entry.layouts ? `${entry.layouts.length} layouts` : `${entry.examples.length} samples`}`
    : planned ? planned.tool : 'Coming soon';
  const badge = !entry ? 'soon' : entry.status === 'preview' ? 'preview' : null;
  return h('a', { class: `side-row${entry ? '' : ' is-soon'}`, href: `#${t.id}`, 'data-tab': t.id, title: badge === 'preview' ? 'Preview template: not approved by the brand team yet' : null },
    h('span', { class: 'tile' }, icon(t.icon)),
    h('span', { class: 'side-text' }, h('span', { class: 'side-name', text: t.label }), h('span', { class: 'side-sub', text: sub })),
    badge ? h('span', { class: 'badge', text: badge }) : null);
});
const createSec = section('create', 'Create', h('nav', { class: 'side-list', 'aria-label': 'Asset types' }, sideRows));
const guideLinks = GUIDE.map(([id, text, ic]) => h('a', { class: 'side-link', href: '#guidelines', 'data-guide': id, onclick: (e) => { e.preventDefault(); goGuide(id); } }, icon(ic), h('span', { text })));
const guideSec = section('guide-nav', 'Guidelines', h('nav', { class: 'side-links', 'aria-label': 'Guideline sections' }, guideLinks));
const sideDynamic = h('div', { class: 'side-dynamic' });
const sidebar = h('aside', { class: 'sidebar', 'aria-label': 'Navigation' },
  h('div', { class: 'side-scroll' }, guideSec, createSec, sideDynamic),
  h('div', { class: 'side-foot' }, icon('hash', { size: 14 }), h('span', {}, 'Questions? Ask in ', h('strong', { text: channel }))));
const main = h('main', { class: 'workspace' });
const appEl = h('div', { class: `app${store.get('side:collapsed') ? ' side-collapsed' : ''}` },
  topbar, sidebar, main, h('div', { class: 'scrim', onclick: () => appEl.classList.remove('side-open') }));
app.replaceWith(appEl);
appEl.id = 'app';

registerCommands(() => [
  ...TABS.map((t) => ({ group: 'Go to', label: entryFor(t) ? t.label : `${t.label} (coming soon)`, icon: t.icon, run: () => { location.hash = t.id; } })),
  { group: 'Go to', label: 'Gallery', icon: 'grid', run: () => { location.hash = 'gallery'; } },
  { group: 'Go to', label: 'Guidelines', icon: 'book', run: () => { location.hash = 'guidelines'; } },
  ...GUIDE.map(([id, text, ic]) => ({ group: 'Guidelines', label: text, icon: ic, keywords: 'brand guidelines', run: () => goGuide(id) })),
  { group: 'View', label: 'Toggle sidebar', icon: 'sidebar', run: toggleSide },
]);

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------
let cleanup = null;
let routeId = 0;
let pendingGuide = null;
window.addEventListener('hashchange', route);
route();

async function route() {
  const token = ++routeId;
  cleanup?.();
  cleanup = null;
  closeMenu();
  appEl.classList.remove('side-open');
  const id = location.hash.slice(1) || store.get('last-tab') || 'one-pager';
  const page = id === 'guidelines' || id === 'gallery' ? id : null;
  const tab = page ? null : (TABS.find((t) => t.id === id) ?? TABS[0]);
  const title = tab ? tab.label : page === 'gallery' ? 'Gallery' : 'Guidelines';

  if (tab) {
    store.set('last-tab', tab.id);
    modeCreate.href = `#${tab.id}`;
  }
  modeCreate.setAttribute('aria-current', tab ? 'page' : 'false');
  modeGallery.setAttribute('aria-current', page === 'gallery' ? 'page' : 'false');
  modeGuide.setAttribute('aria-current', page === 'guidelines' ? 'page' : 'false');
  sideRows.forEach((a) => a.setAttribute('aria-current', tab && a.dataset.tab === tab.id ? 'page' : 'false'));
  crumb.replaceChildren(icon('chevronRight', { size: 14 }), h('span', { text: title }));
  appEl.dataset.view = tab ? (entryFor(tab) ? 'generator' : 'soon') : page;
  document.title = `${title} · Brand Brain`;
  main.replaceChildren();
  sideDynamic.replaceChildren();

  if (page === 'gallery') {
    main.append(h('p', { class: 'loading', text: 'Loading the gallery…' }));
    const data = await loadGallery();
    const ids = [...new Set(data.items.map((i) => i.template))];
    const entries = brand.manifest.templates.filter((t) => ids.includes(t.id));
    const templates = Object.fromEntries(await Promise.all(entries.map(async (e) => [e.id, await loadTemplate(e)])));
    if (token !== routeId) return;
    const view = gallery({ brand, env, data, templates, tabFor: (templateId) => TABS.find((t) => t.template === templateId), openCopy });
    main.replaceChildren(view.main);
    sideDynamic.replaceChildren(...view.side);
    cleanup = view.cleanup;
    return;
  }
  if (!tab) {
    main.append(guidelines());
    if (pendingGuide) { scrollGuide(pendingGuide, 'auto'); pendingGuide = null; }
    return;
  }
  const entry = entryFor(tab);
  if (!entry) {
    main.append(comingSoon(tab));
    return;
  }
  main.append(h('p', { class: 'loading', text: 'Loading template…' }));
  const template = await loadTemplate(entry);
  if (token !== routeId) return; // the user moved on while it loaded
  const view = generator(template, { brand, env, channel, standaloneEnv });
  main.replaceChildren(view.main);
  sideDynamic.replaceChildren(...view.side);
  cleanup = view.cleanup;
}

/** Open a gallery item in its editor, as a copy (with Undo). */
function openCopy(item) {
  const tab = TABS.find((t) => t.template === item.template.id);
  if (!tab) return;
  const key = `state:${item.template.id}`;
  const before = store.get(key);
  store.set(key, structuredClone(item.input));
  location.hash = tab.id;
  toast(`Opened a copy of “${item.title}” by ${item.person.name}.`, {
    action: 'Undo',
    onAction: () => { store.set(key, before); if (location.hash.slice(1) === tab.id) route(); },
  });
}

function goGuide(id) {
  if (appEl.dataset.view === 'guidelines') scrollGuide(id);
  else { pendingGuide = id; location.hash = 'guidelines'; }
  appEl.classList.remove('side-open');
}
function scrollGuide(id, behavior = 'smooth') {
  document.getElementById(`g-${id}`)?.scrollIntoView({ behavior, block: 'start' });
}

// ---------------------------------------------------------------------------
// Coming soon
// ---------------------------------------------------------------------------
function comingSoon(tab) {
  const planned = config.comingSoon.find((c) => c.id === tab.soon);
  const name = planned?.name ?? tab.label;
  return h('section', { class: 'empty' },
    h('div', { class: 'empty-card' },
      h('span', { class: 'tile is-lg' }, icon(tab.icon, { size: 22 })),
      h('p', { class: 'eyebrow', text: 'Coming soon' }),
      h('h1', { text: name }),
      h('p', { class: 'muted', text: `There's no approved template for ${name.toLowerCase()} yet. Please don't improvise one in another tool.` }),
      h('p', { class: 'muted' }, 'Ask the brand team in ', h('strong', { text: channel }), '. They can make it, or point you to an approved asset.'),
      planned ? h('p', { class: 'code-chip' }, icon('sparkles', { size: 14 }), h('span', { text: `Planned MCP tool: ${planned.tool}` })) : null));
}

// ---------------------------------------------------------------------------
// Guidelines (living brand foundations)
// ---------------------------------------------------------------------------
function guidelines() {
  const tokens = flattenTokens(brand.tokensTree);
  const literal = (path) => resolveLiteral(tokens, path);
  const block = (id, title, lede, ...children) => h('section', { id: `g-${id}`, class: 'g-section' },
    h('h2', { text: title }), lede ? h('p', { class: 'g-lede', text: lede }) : null, ...children);
  const sub = (text) => h('h3', { text });

  const swatches = (prefix) => h('div', { class: 'swatches' }, tokens.filter((t) => t.type === 'color' && t.path.startsWith(prefix)).map((t) => {
    const value = literal(t.path);
    return h('figure', { class: 'swatch' }, h('div', { class: 'swatch-color', style: `background: var(--${t.name})` }),
      h('figcaption', {}, h('span', { class: 'swatch-name', text: t.path.replace(/^color\./, '') }), h('span', { class: 'swatch-value', text: value }),
        String(t.value).startsWith('{') ? h('span', { class: 'swatch-ref', text: `→ ${t.value.slice(1, -1).replace(/^color\./, '')}` }) : null));
  }));

  const typeRows = (group, scale) => h('div', { class: 'type-scale' }, tokens.filter((t) => t.path.startsWith(`type.${group}.`)).map((t) => h('div', { class: 'type-row' },
    h('span', { class: 'type-meta' }, h('span', { text: t.path.replace(`type.${group}.`, '') }), h('span', { class: 'muted', text: t.value })),
    h('span', { class: /display|title|stat|quote/.test(t.path) ? 'sample display' : 'sample', style: `font-size: calc(var(--${t.name}) * ${scale})`, text: /stat/.test(t.path) ? '40%' : 'Find the drop-off' }))));

  const m = brand.messaging;
  const card = (title, ...body) => h('article', { class: 'card' }, h('h4', { text: title }), ...body);
  const voice = h('div', { class: 'prose' });
  voice.innerHTML = markdown(brand.voice);

  const view = h('div', { class: 'guide' }, h('div', { class: 'guide-inner' },
    h('header', { class: 'g-head' },
      h('p', { class: 'eyebrow', text: 'Living guidelines' }),
      h('h1', { text: 'Brand foundations' }),
      h('p', { class: 'g-lede', text: 'Read live from the same files the MCP server and templates use. Change a token or rule and every output, and this page, updates.' })),
    block('color', 'Color', 'Templates use the role colors, which point at the core palette. A rebrand changes the core values in one file.',
      sub('Core'), swatches('color.core'), sub('Neutrals'), swatches('color.gray'),
      sub('Roles: what templates use'), swatches('color.surface'), swatches('color.text'), swatches('color.graphic'),
      sub('Interface: hub and editor chrome only'), swatches('color.ui')),
    block('type', 'Type', 'Display: Funnel Display · Body: Inter · Mono: Kode Mono',
      sub('Documents, actual size'), typeRows('doc', 1), sub('Slides, shown at 40%'), typeRows('slide', 0.4)),
    block('voice', 'Voice and tone', null, voice),
    block('rules', 'Writing rules', 'The brand checker scores every asset against these. Edit brand/guidelines/writing-rules.json to add rules.',
      h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', { text: 'Avoid' }), h('th', { text: 'Instead' }))),
        h('tbody', {}, brand.rules.bannedPhrases.map((b) => h('tr', {}, h('td', { text: b.phrase }), h('td', { text: b.suggest })))))),
      h('ul', { class: 'rule-list' }, brand.rules.styleRules.map((r) => h('li', {}, h('span', { class: `chip ${r.level === 'warning' ? 'is-warning' : 'is-ok'}` }, h('span', { class: 'dot' }), r.level), h('span', { text: r.message }))))),
    block('messaging', 'Messaging', null,
      h('p', { class: 'notice' }, icon('alert', { size: 15 }), h('span', { text: `${m.$status} Last updated ${m.lastUpdated}.` })),
      sub('Products'),
      h('div', { class: 'cards' }, Object.values(m.products).map((p) => card(p.name, h('p', { text: p.oneLiner }),
        h('ul', {}, p.valueProps.map((v) => h('li', {}, h('strong', { text: `${v.title}: ` }), v.body))),
        h('p', { class: 'card-foot', text: `Proof points: ${p.proofPoints.map((pp) => `${pp.value} ${pp.label}${pp.sample ? ' (sample)' : ''}`).join(' · ')}` })))),
      sub('Personas'),
      h('div', { class: 'cards' }, Object.values(m.personas).map((p) => card(p.name, h('p', { text: p.angle }), h('p', { class: 'card-foot', text: `Cares about: ${p.cares.join(', ')}` })))),
      sub('Industries'),
      h('div', { class: 'cards' }, Object.values(m.industries).map((i) => card(i.name, h('p', { text: i.context }), h('p', { class: 'card-foot', text: i.hooks.join(' · ') }))))),
    block('gates', 'Review gates', `These moments always involve the brand team. Matching assets get a DRAFT watermark, and some can't be exported until reviewed. Ask in ${channel}.`,
      h('div', { class: 'cards' }, config.reviewGates.gates.map((g) => card(g.label,
        h('p', {}, h('span', { class: `chip ${g.blockExport ? 'is-error' : 'is-draft'}` }, h('span', { class: 'dot' }), g.blockExport ? 'Export blocked' : 'Draft watermark')),
        h('p', { class: 'card-foot', text: g.keywords.join(', ') }))))),
    block('templates', 'Templates', 'Audit note: the MCP server logs every asset it generates (output/generation-log.jsonl). Assets made outside Brand Brain aren’t covered.',
      h('div', { class: 'cards' },
        brand.manifest.templates.map((t) => card(t.name,
          h('p', {}, h('span', { class: `chip ${t.status === 'available' ? 'is-ok' : 'is-warning'}`, title: t.status === 'preview' ? 'Visible in the hub to try out. Not offered to chat apps until the brand team approves it.' : 'Approved. Available in the hub and to chat apps.' }, h('span', { class: 'dot' }), t.status === 'available' ? 'Approved' : 'Preview')),
          h('p', { class: 'card-foot mono', text: t.tool }),
          h('p', {}, h('a', { class: 'text-link', href: `#${TABS.find((x) => x.template === t.id)?.id ?? t.id}` }, 'Open generator', icon('chevronRight', { size: 14 }))))),
        config.comingSoon.filter((c) => !TABS.some((t) => t.soon === c.id && entryFor(t))).map((c) => card(c.name, h('p', { class: 'card-foot mono', text: `${c.tool} (planned)` })))))));

  // Highlight the section you're reading in the sidebar.
  const spy = new IntersectionObserver((entries) => {
    const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (!visible) return;
    const id = visible.target.id.replace('g-', '');
    guideLinks.forEach((a) => a.setAttribute('aria-current', String(a.dataset.guide === id)));
  }, { root: view, rootMargin: '0px 0px -70% 0px' });
  requestAnimationFrame(() => view.querySelectorAll('.g-section').forEach((s) => spy.observe(s)));
  cleanup = () => spy.disconnect();
  return view;
}
