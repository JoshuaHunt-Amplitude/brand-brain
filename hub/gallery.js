/**
 * Gallery (preview): every asset made with Brand Brain, with who made it.
 *
 * Today it reads SAMPLE data (gallery/sample-gallery.json): fictional
 * Amplitude people, each item pointing at a template example. The real
 * version reads the generation log, where the creator comes from SSO.
 *
 * Thumbnails are the real assets, rendered by the same engine and scaled down,
 * and only rendered once a card scrolls into view.
 */
import { h } from './form.js';
import { icon } from './icons.js';
import { menu, registerCommands, section, store } from './ui.js';
import { evaluateState, pageSize, renderState } from './engine.js';

const STATUS = {
  approved: { label: 'Approved', cls: 'is-ok', help: 'Reviewed and approved by the brand team.' },
  review: { label: 'Needs review', cls: 'is-draft', help: 'A review gate fired. Waiting on the brand team.' },
  ready: { label: 'Ready', cls: '', help: 'Self-serve: passed the brand check, no review needed.' },
};
const SORTS = { newest: 'Newest first', oldest: 'Oldest first', score: 'Highest score', title: 'Title A–Z' };
const AVATAR_COLORS = 6;

const initials = (name) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const hash = (s) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
export function avatar(person, size = '') {
  return h('span', { class: `avatar av-${hash(person.id) % AVATAR_COLORS} ${size}`, title: person.name, 'aria-hidden': 'true', text: initials(person.name) });
}

function when(iso) {
  const then = new Date(iso);
  const days = Math.floor((Date.now() - then.getTime()) / 864e5);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * @param {object} ctx { brand, env, data, templates: { [id]: template }, tabFor(templateId), openCopy(item) }
 */
export function gallery(ctx) {
  const { brand, env, data, templates, tabFor } = ctx;
  const people = Object.fromEntries(data.people.map((p) => [p.id, p]));
  const weekAgo = Date.now() - 7 * 864e5;
  const cleanups = [];

  // Evaluate every item once: score, gates, status.
  const items = data.items.map((item) => {
    const template = templates[item.template];
    const example = template?.examples[item.example];
    if (!template || !example) return null;
    const input = structuredClone(example.input);
    const ev = evaluateState(template, input, brand);
    const status = item.review === 'approved' ? 'approved' : ev.gate.triggered.length ? 'review' : 'ready';
    return { ...item, template, input, ev, status, person: people[item.creator], tab: tabFor(item.template), time: new Date(item.createdAt).getTime() };
  }).filter(Boolean);

  const saved = store.get('gallery:filters') ?? {};
  const f = { type: 'all', creator: null, status: null, recent: false, query: '', sort: 'newest', view: 'grid', ...saved, query: '' };
  const save = () => store.set('gallery:filters', { ...f, query: '' });

  // -------------------------------------------------------------------------
  // Toolbar
  // -------------------------------------------------------------------------
  const search = h('input', { type: 'text', class: 'gal-search-input', placeholder: 'Search titles, people, purpose', 'aria-label': 'Search the gallery', oninput: (e) => { f.query = e.target.value; draw(); } });
  const creatorBtn = h('button', { type: 'button', class: 'tool-btn gal-filter', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => menu(creatorBtn, [
    { label: 'Anyone', active: !f.creator, run: () => set({ creator: null }) },
    ...data.people.map((p) => ({ label: p.name, icon: avatar(p, 'is-xs'), hint: String(items.filter((i) => i.creator === p.id).length), active: f.creator === p.id, run: () => set({ creator: p.id }) })),
  ]) });
  const statusBtn = h('button', { type: 'button', class: 'tool-btn gal-filter', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => menu(statusBtn, [
    { label: 'Any status', active: !f.status, run: () => set({ status: null }) },
    ...Object.entries(STATUS).map(([id, s]) => ({ label: s.label, icon: h('span', { class: `status-dot ${s.cls}` }, h('span', { class: 'dot' })), active: f.status === id, run: () => set({ status: id }) })),
  ]) });
  const sortBtn = h('button', { type: 'button', class: 'tool-btn gal-filter', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => menu(sortBtn, Object.entries(SORTS).map(([id, label]) => ({ label, active: f.sort === id, run: () => set({ sort: id }) })), { align: 'end' }) });
  const viewToggle = h('div', { class: 'segmented gal-view', role: 'radiogroup', 'aria-label': 'View' },
    ['grid', 'list'].map((v) => h('button', { type: 'button', class: 'seg-item', role: 'radio', 'data-view': v, title: v === 'grid' ? 'Grid' : 'List', 'aria-label': v === 'grid' ? 'Grid' : 'List', onclick: () => set({ view: v }) }, icon(v === 'grid' ? 'grid' : 'notes', { size: 14 }))));
  const typeTabs = h('div', { class: 'gal-types', role: 'tablist', 'aria-label': 'Asset type' });

  const results = h('div', { class: 'gal-results' });
  const countEl = h('span', { class: 'gal-count' });
  const main = h('section', { class: 'gal' },
    h('div', { class: 'gal-inner' },
      h('header', { class: 'gal-head' },
        h('div', {},
          h('h1', { text: 'Gallery' }),
          h('p', { class: 'gal-lede', text: 'Every asset made with Brand Brain, who made it, and where it stands with the brand team.' })),
        h('span', { class: 'chip is-warning', title: data.$status }, h('span', { class: 'dot' }), 'Sample data')),
      h('div', { class: 'gal-bar' },
        h('label', { class: 'gal-search' }, icon('search', { size: 14 }), search),
        creatorBtn, statusBtn, h('span', { class: 'grow' }), countEl, sortBtn, viewToggle),
      typeTabs,
      results));

  // -------------------------------------------------------------------------
  // Sidebar: quick views + creators
  // -------------------------------------------------------------------------
  const quick = [
    { id: 'all', label: 'All assets', icon: 'grid', apply: { status: null, recent: false, creator: null, type: 'all' }, count: () => items.length },
    { id: 'review', label: 'Needs review', icon: 'shield', apply: { status: 'review', recent: false }, count: () => items.filter((i) => i.status === 'review').length },
    { id: 'approved', label: 'Approved', icon: 'check', apply: { status: 'approved', recent: false }, count: () => items.filter((i) => i.status === 'approved').length },
    { id: 'week', label: 'This week', icon: 'notes', apply: { recent: true, status: null }, count: () => items.filter((i) => i.time >= weekAgo).length },
  ];
  const quickLinks = quick.map((q) => h('button', { type: 'button', class: 'side-link', onclick: () => set(q.apply) },
    icon(q.icon), h('span', { class: 'grow', text: q.label }), h('span', { class: 'side-count', text: String(q.count()) })));
  const personLinks = data.people.map((p) => h('button', { type: 'button', class: 'side-link side-person', title: `${p.title}, ${p.team}`, onclick: () => set({ creator: f.creator === p.id ? null : p.id }) },
    avatar(p, 'is-xs'), h('span', { class: 'grow', text: p.name }), h('span', { class: 'side-count', text: String(items.filter((i) => i.creator === p.id).length) })));
  const side = [
    section('gallery-views', 'Gallery', h('nav', { class: 'side-links' }, quickLinks)),
    section('gallery-people', 'Creators', h('nav', { class: 'side-links' }, personLinks), { meta: String(data.people.length) }),
  ];

  function set(patch) {
    Object.assign(f, patch);
    save();
    draw();
  }

  // -------------------------------------------------------------------------
  // Thumbnails: rendered lazily, scaled to fit their box
  // -------------------------------------------------------------------------
  const html = new Map();
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      const item = items.find((i) => i.id === e.target.dataset.item);
      const frame = e.target.querySelector('iframe');
      if (!html.has(item.id)) {
        const meta = { title: item.title, mode: 'export', channel: brand.config.brandHelpChannel, gate: item.ev.gate };
        html.set(item.id, renderState(item.template, item.ev, meta, env));
      }
      frame.srcdoc = html.get(item.id);
    }
  }, { rootMargin: '200px' });
  cleanups.push(() => io.disconnect());

  function fitThumb(box) {
    const { W, H } = pageSize(templates[box.dataset.template].schema);
    const frame = box.querySelector('.gal-frame');
    const bw = box.clientWidth;
    const bh = box.clientHeight;
    const pad = 18;
    const tall = H / W > 1.4; // web pages: fit the width, show the top
    const s = tall ? (bw - pad * 2) / W : Math.min((bw - pad * 2) / W, (bh - pad * 2) / H);
    frame.style.width = `${W}px`;
    frame.style.height = `${H}px`;
    frame.style.transform = `scale(${s})`;
    frame.style.left = `${Math.round((bw - W * s) / 2)}px`;
    frame.style.top = tall ? `${pad}px` : `${Math.round((bh - H * s) / 2)}px`;
  }
  const ro = new ResizeObserver(() => results.querySelectorAll('.gal-thumb').forEach(fitThumb));
  ro.observe(results);
  cleanups.push(() => ro.disconnect());

  // -------------------------------------------------------------------------
  // Draw
  // -------------------------------------------------------------------------
  const statusChip = (item) => h('span', { class: `chip ${STATUS[item.status].cls}`, title: STATUS[item.status].help }, h('span', { class: 'dot' }), STATUS[item.status].label);
  const open = (item) => ctx.openCopy(item);
  const activate = (item) => ({ tabindex: '0', role: 'button', 'aria-label': `Open a copy of ${item.title} by ${item.person.name}`,
    onclick: () => open(item), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(item); } } });

  function card(item) {
    const thumb = h('div', { class: 'gal-thumb', 'data-item': item.id, 'data-template': item.template.id },
      h('div', { class: 'gal-frame' }, h('iframe', { title: `${item.title} preview`, tabindex: '-1', 'aria-hidden': 'true', loading: 'lazy' })),
      h('span', { class: 'gal-type' }, icon(item.tab?.icon ?? 'doc', { size: 13 }), item.template.schema.name),
      item.template.schema.status === 'preview' ? h('span', { class: 'gal-preview', title: 'Made with a preview template' }, 'Preview') : null,
      h('span', { class: 'gal-open' }, 'Open a copy'));
    return h('article', { class: 'gal-card', ...activate(item) },
      thumb,
      h('div', { class: 'gal-info' },
        h('p', { class: 'gal-name', text: item.title }),
        h('div', { class: 'gal-person' }, avatar(item.person),
          h('span', { class: 'gal-person-text' }, h('span', { class: 'gal-person-name', text: item.person.name }), h('span', { class: 'gal-person-role', text: item.person.title }))),
        h('div', { class: 'gal-foot' }, statusChip(item),
          h('span', { class: 'gal-score', title: 'Brand check score' }, String(item.ev.check.score)),
          h('span', { class: 'gal-date', title: new Date(item.createdAt).toLocaleString(), text: when(item.createdAt) }))));
  }

  function row(item) {
    return h('div', { class: 'gal-row', ...activate(item) },
      h('span', { class: 'tile' }, icon(item.tab?.icon ?? 'doc')),
      h('span', { class: 'gal-row-title' }, h('span', { class: 'gal-name', text: item.title }), h('span', { class: 'gal-row-kind', text: item.input.purpose ?? item.template.schema.name })),
      h('span', { class: 'gal-person' }, avatar(item.person, 'is-sm'),
        h('span', { class: 'gal-person-text' }, h('span', { class: 'gal-person-name', text: item.person.name }), h('span', { class: 'gal-person-role', text: item.person.team }))),
      statusChip(item),
      h('span', { class: 'gal-score', text: String(item.ev.check.score) }),
      h('span', { class: 'gal-date', text: when(item.createdAt) }));
  }

  function draw() {
    const q = f.query.trim().toLowerCase();
    const matchesBase = (i) => (!f.creator || i.creator === f.creator)
      && (!f.status || i.status === f.status)
      && (!f.recent || i.time >= weekAgo)
      && (!q || `${i.title} ${i.person.name} ${i.person.title} ${i.person.team} ${i.input.purpose ?? ''} ${i.template.schema.name}`.toLowerCase().includes(q));
    const base = items.filter(matchesBase);
    const shown = base.filter((i) => f.type === 'all' || i.template.id === f.type);
    const sorters = {
      newest: (a, b) => b.time - a.time,
      oldest: (a, b) => a.time - b.time,
      score: (a, b) => b.ev.check.score - a.ev.check.score || b.time - a.time,
      title: (a, b) => a.title.localeCompare(b.title),
    };
    shown.sort(sorters[f.sort] ?? sorters.newest);

    // Type tabs with counts (counts respect the other filters).
    const types = [...new Set(items.map((i) => i.template.id))];
    typeTabs.replaceChildren(
      h('button', { type: 'button', role: 'tab', class: `gal-tab${f.type === 'all' ? ' is-on' : ''}`, 'aria-selected': String(f.type === 'all'), onclick: () => set({ type: 'all' }) }, 'All', h('span', { class: 'gal-tab-n', text: String(base.length) })),
      ...types.map((id) => {
        const t = templates[id];
        const n = base.filter((i) => i.template.id === id).length;
        return h('button', { type: 'button', role: 'tab', class: `gal-tab${f.type === id ? ' is-on' : ''}${n ? '' : ' is-empty'}`, 'aria-selected': String(f.type === id), onclick: () => set({ type: id }) },
          icon(tabFor(id)?.icon ?? 'doc', { size: 14 }), t.schema.name, h('span', { class: 'gal-tab-n', text: String(n) }));
      }));

    creatorBtn.replaceChildren(f.creator ? avatar(people[f.creator], 'is-xs') : icon('search', { size: 14 }), h('span', { text: f.creator ? people[f.creator].name : 'Creator' }), icon('chevronDown', { size: 12 }));
    creatorBtn.classList.toggle('is-set', !!f.creator);
    statusBtn.replaceChildren(f.status ? h('span', { class: `status-dot ${STATUS[f.status].cls}` }, h('span', { class: 'dot' })) : icon('shield', { size: 14 }), h('span', { text: f.status ? STATUS[f.status].label : f.recent ? 'This week' : 'Status' }), icon('chevronDown', { size: 12 }));
    statusBtn.classList.toggle('is-set', !!f.status || f.recent);
    sortBtn.replaceChildren(h('span', { text: SORTS[f.sort] }), icon('chevronDown', { size: 12 }));
    viewToggle.querySelectorAll('.seg-item').forEach((b) => { const on = b.dataset.view === f.view; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', String(on)); });
    countEl.textContent = `${shown.length} of ${items.length}`;

    quickLinks.forEach((a, n) => {
      const q2 = quick[n];
      const on = q2.id === 'all' ? (!f.status && !f.recent && !f.creator && f.type === 'all') : q2.id === 'week' ? f.recent : f.status === q2.id;
      a.setAttribute('aria-current', String(on));
    });
    personLinks.forEach((a, n) => a.setAttribute('aria-current', String(f.creator === data.people[n].id)));

    if (!shown.length) {
      results.replaceChildren(h('div', { class: 'gal-empty' }, icon('search', { size: 20 }), h('p', { text: 'Nothing matches these filters.' }),
        h('button', { type: 'button', class: 'btn', onclick: () => { search.value = ''; set({ type: 'all', creator: null, status: null, recent: false, query: '' }); }, text: 'Clear filters' })));
      return;
    }
    if (f.view === 'list') {
      results.replaceChildren(h('div', { class: 'gal-list' },
        h('div', { class: 'gal-row gal-row-head', 'aria-hidden': 'true' }, h('span'), h('span', { text: 'Asset' }), h('span', { text: 'Creator' }), h('span', { text: 'Status' }), h('span', { text: 'Score' }), h('span', { text: 'Created' })),
        shown.map(row)));
      return;
    }
    const grid = h('div', { class: 'gal-grid' }, shown.map(card));
    results.replaceChildren(grid);
    grid.querySelectorAll('.gal-thumb').forEach((box) => { fitThumb(box); io.observe(box); });
  }

  cleanups.push(registerCommands(() => [
    { group: 'Gallery', label: 'Show assets that need review', icon: 'shield', run: () => set({ status: 'review', recent: false }) },
    { group: 'Gallery', label: 'Show approved assets', icon: 'check', run: () => set({ status: 'approved', recent: false }) },
    { group: 'Gallery', label: 'Clear gallery filters', icon: 'x', run: () => { search.value = ''; set({ type: 'all', creator: null, status: null, recent: false, query: '' }); } },
    ...data.people.map((p) => ({ group: 'Gallery', label: `Assets by ${p.name}`, icon: 'search', keywords: `${p.title} ${p.team}`, run: () => set({ creator: p.id }) })),
  ]));

  draw();
  requestAnimationFrame(() => results.querySelectorAll('.gal-thumb').forEach(fitThumb));
  return { main, side, cleanup: () => cleanups.forEach((fn) => fn()) };
}
