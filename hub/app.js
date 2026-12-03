/**
 * Brand Brain hub: build, check and export brand assets in the browser.
 *
 * Static on purpose: it runs on GitHub Pages or `npm run dev` with no server.
 * It uses the same core engine and template files as the MCP server.
 *
 *   app.js        shell (top bar, sidebar, themes), routing, coming-soon view
 *   create.js     the front door: prompt + context → drafts, questions, refine
 *   composer.js   the rule-based stand-in for the model that writes the drafts
 *   anywhere.js   concept: how Brand Brain works inside Claude and ChatGPT
 *   guidelines.js living brand guidelines, "check my copy", "ask the brand"
 *   generator.js  the visual editor for any template (canvas, inspector, slide strip)
 *   gallery.js    every asset made with Brand Brain, and who made it (sample data for now)
 *   engine.js     validate → check → gates → render, shared by generator and gallery
 *   form.js       inspector fields built from a template's schema.json
 *   ui.js         toasts, sections, menus, ⌘K command palette
 *   icons.js      line icons
 *
 * Routes: #create (home)  #anywhere  #gallery  #guidelines
 *         editors: #one-pager  #deck  #social  #ads  #templates  #web
 */
import { loadBrand, loadGallery, loadTemplate, renderEnv } from './loader.js';
import { h } from './form.js';
import { icon } from './icons.js';
import { generator } from './generator.js';
import { collectWork, gallery } from './gallery.js';
import { create } from './create.js';
import { anywhere } from './anywhere.js';
import { guidelines as guidelinesView, GUIDE } from './guidelines.js';
import { FORMATS } from './composer.js';
import { closeMenu, kbd, menu, modKey, openPalette, registerCommands, section, store, toast } from './ui.js';

// Interface themes (the assets keep their own brand styling). ?theme=paper in
// the URL picks one and remembers it, so variants can be shared as links.
const THEMES = [
  { id: 'studio', label: 'Studio', sub: 'Dark, soft glass' },
  { id: 'paper', label: 'Paper', sub: 'Light, Swiss grid' },
  { id: 'grid', label: 'Grid', sub: 'Dark, Swiss grid' },
];
const urlTheme = new URLSearchParams(location.search).get('theme');
if (THEMES.some((t) => t.id === urlTheme)) store.set('theme', urlTheme);
function applyTheme(id) {
  const theme = THEMES.find((t) => t.id === id) ?? THEMES[0];
  document.documentElement.dataset.theme = theme.id;
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme.id === 'paper' ? 'light' : 'dark');
  store.set('theme', theme.id);
  return theme;
}
applyTheme(store.get('theme'));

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
const tabForTemplate = (templateId) => TABS.find((t) => t.template === templateId);
const PAGES = { create: 'Create', anywhere: 'In Claude and ChatGPT', gallery: 'Gallery', guidelines: 'Guidelines' };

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

/** Every template the composer can write, loaded once. */
async function composerTemplates() {
  const entries = FORMATS.map((f) => brand.manifest.templates.find((t) => t.id === f.template && USABLE.has(t.status))).filter(Boolean);
  return Object.fromEntries(await Promise.all(entries.map(async (e) => [e.id, await loadTemplate(e)])));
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
const modeCreate = h('a', { class: 'seg-item', href: '#create' }, 'Create');
const modeGuide = h('a', { class: 'seg-item', href: '#guidelines' }, 'Guidelines');
const modeGallery = h('a', { class: 'seg-item', href: '#gallery' }, 'Gallery');
const protoDismissed = store.get('proto:dismissed');
const protoPill = protoDismissed ? null : h('div', { class: 'proto-pill', title: `Placeholder tokens and SAMPLE messaging. Not for external use yet. Questions: ${channel}.` },
  h('span', { text: 'Prototype · sample data' }),
  h('button', { type: 'button', class: 'pill-x', 'aria-label': 'Dismiss', onclick: (e) => { e.currentTarget.parentElement.remove(); store.set('proto:dismissed', true); } }, icon('x', { size: 12 })));
const themeBtn = h('button', { type: 'button', class: 'tool-btn icon-only', title: 'Interface theme', 'aria-label': 'Interface theme', 'aria-haspopup': 'menu', 'aria-expanded': 'false',
  onclick: () => menu(themeBtn, [{ heading: 'Interface theme' }, ...THEMES.map((t) => ({ label: t.label, hint: t.sub, icon: h('span', { class: `theme-swatch is-${t.id}`, 'aria-hidden': 'true' }), active: document.documentElement.dataset.theme === t.id, run: () => setTheme(t.id) }))], { align: 'end' }) }, icon('palette'));
function setTheme(id) {
  const t = applyTheme(id);
  toast(`Theme: ${t.label}. ${t.sub}.`);
}

const topbar = h('header', { class: 'topbar' },
  h('div', { class: 'tb-start' },
    h('button', { type: 'button', class: 'tool-btn icon-only', title: 'Toggle sidebar', 'aria-label': 'Toggle sidebar', onclick: toggleSide }, icon('sidebar')),
    h('a', { class: 'brand', href: '#create' }, logo, h('span', { class: 'brand-sep', 'aria-hidden': 'true' }), h('span', { class: 'brand-name', text: 'Brand Brain' })),
    crumb),
  h('nav', { class: 'segmented tb-modes', 'aria-label': 'Mode' },
    modeCreate, modeGallery, modeGuide),
  h('div', { class: 'tb-end' },
    h('button', { type: 'button', class: 'search-btn', onclick: openPalette, title: 'Search commands', 'aria-label': `Search commands (${modKey}K)` }, icon('search', { size: 14 }), h('span', { class: 'search-label', text: 'Commands' }), kbd(`${modKey}K`)),
    themeBtn,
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
const createSec = section('create', 'Editors', h('nav', { class: 'side-list', 'aria-label': 'Asset editors' }, sideRows));
const guideLinks = GUIDE.map(([id, text, ic]) => h('a', { class: 'side-link', href: '#guidelines', 'data-guide': id, onclick: (e) => { e.preventDefault(); goGuide(id); } }, icon(ic), h('span', { text })));
const guideSec = section('guide-nav', 'Guidelines', h('nav', { class: 'side-links', 'aria-label': 'Guideline sections' }, guideLinks));
const sideDynamic = h('div', { class: 'side-dynamic' });
const sidebar = h('aside', { class: 'sidebar', 'aria-label': 'Navigation' },
  h('div', { class: 'side-scroll' }, guideSec, sideDynamic, createSec),
  h('div', { class: 'side-foot' }, icon('hash', { size: 14 }), h('span', {}, 'Questions? Ask in ', h('strong', { text: channel }))));
const main = h('main', { class: 'workspace' });
const appEl = h('div', { class: `app${store.get('side:collapsed') ? ' side-collapsed' : ''}` },
  topbar, sidebar, main, h('div', { class: 'scrim', onclick: () => appEl.classList.remove('side-open') }));
app.replaceWith(appEl);
appEl.id = 'app';
// Escape closes the sidebar drawer on narrow screens.
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && appEl.classList.contains('side-open')) appEl.classList.remove('side-open'); });

registerCommands(() => [
  { group: 'Go to', label: 'Create: new brief', icon: 'sparkles', keywords: 'prompt make generate', run: () => { location.hash = 'create'; } },
  ...TABS.map((t) => ({ group: 'Go to', label: entryFor(t) ? `${t.label} editor` : `${t.label} (coming soon)`, icon: t.icon, run: () => { location.hash = t.id; } })),
  { group: 'Go to', label: 'Gallery', icon: 'grid', run: () => { location.hash = 'gallery'; } },
  { group: 'Go to', label: 'Guidelines', icon: 'book', run: () => { location.hash = 'guidelines'; } },
  { group: 'Go to', label: 'How it works in Claude and ChatGPT', icon: 'sparkles', keywords: 'mcp chat anywhere', run: () => { location.hash = 'anywhere'; } },
  ...GUIDE.map(([id, text, ic]) => ({ group: 'Guidelines', label: text, icon: ic, keywords: 'brand guidelines', run: () => goGuide(id) })),
  ...THEMES.map((t) => ({ group: 'Theme', label: `Theme: ${t.label}`, hint: t.sub, icon: 'palette', run: () => setTheme(t.id) })),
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
  const id = location.hash.slice(1) || 'create';
  const page = PAGES[id] ? id : null;
  const tab = page ? null : (TABS.find((t) => t.id === id) ?? null);
  if (!page && !tab) { location.replace('#create'); return; } // unknown link → home
  const title = tab ? tab.label : PAGES[page];
  const inCreate = !!tab || page === 'create' || page === 'anywhere';

  modeCreate.setAttribute('aria-current', inCreate ? 'page' : 'false');
  modeGallery.setAttribute('aria-current', page === 'gallery' ? 'page' : 'false');
  modeGuide.setAttribute('aria-current', page === 'guidelines' ? 'page' : 'false');
  sideRows.forEach((a) => a.setAttribute('aria-current', tab && a.dataset.tab === tab.id ? 'page' : 'false'));
  if (page !== 'guidelines') guideLinks.forEach((a) => a.setAttribute('aria-current', 'false'));
  // Editors and the concept page sit under Create in the breadcrumb.
  const back = tab && store.get('compose:return')?.template === tab.template && store.get('compose:session') ? 'Back to brief' : 'Create';
  crumb.replaceChildren(...(tab || page === 'anywhere'
    ? [icon('chevronRight', { size: 14 }), h('a', { class: 'crumb-link', href: '#create', text: back }), icon('chevronRight', { size: 14 }), h('span', { text: title })]
    : [icon('chevronRight', { size: 14 }), h('span', { text: title })]));
  appEl.dataset.view = tab ? (entryFor(tab) ? 'generator' : 'soon') : page;
  document.title = `${title} · Brand Brain`;
  main.replaceChildren(h('p', { class: 'loading', text: 'Loading…' }));
  sideDynamic.replaceChildren();

  try {
    let view;
    if (page === 'create' || page === 'anywhere') {
      const templates = await composerTemplates();
      if (token !== routeId) return;
      view = (page === 'create' ? create : anywhere)({ brand, env, channel, templates, tabForTemplate, standaloneEnv });
    } else if (page === 'gallery') {
      const data = await loadGallery();
      const mine = store.get('gallery:mine') ?? [];
      const work = collectWork(brand); // drafts from your briefs and what's open in the editor (My assets)
      const ids = [...new Set([...data.items, ...mine, ...work].map((i) => i.template))];
      const entries = brand.manifest.templates.filter((t) => ids.includes(t.id));
      const templates = Object.fromEntries(await Promise.all(entries.map(async (e) => [e.id, await loadTemplate(e)])));
      if (token !== routeId) return;
      view = gallery({ brand, env, data, mine, work, templates, tabFor: tabForTemplate, openCopy, remix });
    } else if (page === 'guidelines') {
      view = guidelinesView({ brand, channel, tabForTemplate, entryFor: (id) => entryFor(tabForTemplate(id) ?? { template: id }), onSection: (sid) => guideLinks.forEach((a) => a.setAttribute('aria-current', String(a.dataset.guide === sid))) });
    } else if (!entryFor(tab)) {
      view = { main: comingSoon(tab), side: [], cleanup: null };
    } else {
      const template = await loadTemplate(entryFor(tab));
      if (token !== routeId) return; // the user moved on while it loaded
      view = generator(template, { brand, env, channel, standaloneEnv });
    }
    main.replaceChildren(view.main);
    sideDynamic.replaceChildren(...(view.side ?? []));
    cleanup = view.cleanup;
    if (page === 'guidelines' && pendingGuide) { scrollGuide(pendingGuide, 'auto'); pendingGuide = null; }
  } catch (error) {
    if (token !== routeId) return;
    console.error(error);
    main.replaceChildren(h('div', { class: 'fatal' }, h('h2', { text: `Couldn’t open ${title}.` }), h('p', { class: 'muted', text: error.message }),
      h('p', {}, h('button', { type: 'button', class: 'btn', text: 'Try again', onclick: route }))));
  }
}

/** Open a gallery item in its editor, as a copy (with Undo). */
function openCopy(item) {
  const tab = tabForTemplate(item.template.id);
  if (!tab) return;
  const key = `state:${item.template.id}`;
  const before = store.get(key);
  store.set(key, structuredClone(item.input));
  store.set(`state-at:${item.template.id}`, new Date().toISOString());
  location.hash = tab.id;
  toast(item.mine ? `Opened “${item.title}” in the editor.` : `Opened a copy of “${item.title}” by ${item.person.name}.`, {
    action: 'Undo',
    onAction: () => { store.set(key, before); if (location.hash.slice(1) === tab.id) route(); },
  });
}

/** Start a new brief from a gallery item: same request, same format. */
function remix(item) {
  const prior = store.get('compose:session');
  store.set('compose:remix', { request: item.brief ?? item.input.purpose ?? item.title, templates: item.formats ?? [item.template.id], title: item.title, by: item.person.name });
  location.hash = 'create';
  if (prior) toast('Started a new brief from that asset. Your last brief is under Recent briefs.');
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
