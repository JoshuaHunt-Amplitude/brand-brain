/**
 * Gallery (preview): every asset made with Brand Brain, who made it, and how
 * to find the good stuff once there are thousands.
 *
 * Three ways in, because a single stream of files turns into noise:
 *   Showcase     editorial: brand-team picks, fresh this week, most remixed,
 *                yours, and collections to browse
 *   Collections  campaigns, accounts, launches and events, each a kit you can
 *                open or remix; plus smart collections that file themselves
 *   All assets   the searchable library: filters that stick, type tabs, grid
 *                or list, grouped by week
 *
 * Today it reads SAMPLE data (gallery/sample-gallery.json) plus anything you
 * saved from Create in this browser. The real version reads the generation
 * log, where the creator comes from SSO.
 *
 * Thumbnails are the real assets, rendered by the same engine and scaled
 * down, and only rendered once a card scrolls into view.
 */
import { h, setAt } from './form.js';
import { icon } from './icons.js';
import { menu, registerCommands, store } from './ui.js';
import { evaluateState, pageSize, renderState } from './engine.js';

const STATUS = {
  approved: { label: 'Approved', cls: 'is-ok', help: 'Reviewed and approved by the brand team.' },
  review: { label: 'Needs review', cls: 'is-draft', help: 'A review gate fired. Waiting on the brand team.' },
  ready: { label: 'Ready', cls: '', help: 'Self-serve: passed the brand check, no review needed.' },
};
const SORTS = { newest: 'Newest first', oldest: 'Oldest first', score: 'Highest score', remixes: 'Most remixed', title: 'Title A–Z' };
const VIEWS = [['showcase', 'Showcase', 'sparkles'], ['collections', 'Collections', 'layout'], ['all', 'All assets', 'grid']];
const KIND_ICON = { Account: 'doc', Campaign: 'megaphone', Launch: 'sparkles', Event: 'hash', Internal: 'book' };
const AVATAR_COLORS = 6;
const YOU = { id: 'you', name: 'You', title: 'Saved from Create', team: 'This browser' };

/** Smart collections: they file themselves by rule, so nobody has to maintain them. */
const SMART = [
  { id: 'picks', label: 'Brand team picks', icon: 'check', rule: (i) => i.featured },
  { id: 'review', label: 'Waiting on review', icon: 'shield', rule: (i) => i.status === 'review' },
  { id: 'top', label: 'Scored 95 and up', icon: 'sparkles', rule: (i) => i.ev.check.score >= 95 },
  { id: 'finserv', label: 'Made for financial services', icon: 'notes', rule: (i) => /financ|bank/i.test(`${i.input.industry ?? ''} ${i.title}`) },
  { id: 'launch', label: 'Launch material', icon: 'megaphone', rule: (i) => i.ev.gate.triggered.some((g) => g.id === 'launches') },
];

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
function bucket(time) {
  const days = (Date.now() - time) / 864e5;
  return days < 7 ? 'This week' : days < 31 ? 'This month' : 'Earlier';
}

/**
 * @param {object} ctx { brand, env, data, mine, templates: { [id]: template }, tabFor(templateId), openCopy(item), remix(item) }
 */
export function gallery(ctx) {
  const { brand, env, data, templates, tabFor } = ctx;
  const people = Object.fromEntries([...data.people, YOU].map((p) => [p.id, p]));
  const collections = data.collections ?? [];
  const byCollection = Object.fromEntries(collections.map((c) => [c.id, c]));
  const weekAgo = Date.now() - 7 * 864e5;
  const cleanups = [];

  // Evaluate every item once: score, gates, status.
  const items = [...(ctx.mine ?? []), ...data.items].map((item) => {
    const template = templates[item.template];
    const base = item.input ?? template?.examples[item.example]?.input;
    if (!template || !base) return null;
    const input = structuredClone(base);
    for (const [path, value] of Object.entries(item.overrides ?? {})) setAt(input, path.split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p)), value);
    const ev = evaluateState(template, input, brand);
    const status = item.review === 'approved' ? 'approved' : ev.gate.triggered.length ? 'review' : 'ready';
    return { collections: [], ...item, mine: item.creator === 'you', template, input, ev, status, person: people[item.creator] ?? YOU, tab: tabFor(item.template), time: new Date(item.createdAt).getTime() };
  }).filter(Boolean);
  const mineCount = items.filter((i) => i.mine).length;

  // Saved filters stick, but only if they still point at something real.
  const saved = store.get('gallery:filters') ?? {};
  const f = { view: 'showcase', collection: null, smart: null, type: 'all', creator: null, status: null, recent: false, mine: false, query: '', sort: 'newest', layout: 'grid', ...saved, query: '' };
  if (!VIEWS.some(([v]) => v === f.view)) f.view = 'showcase';
  if (f.collection && !byCollection[f.collection]) f.collection = null;
  if (f.smart && !SMART.some((s) => s.id === f.smart)) f.smart = null;
  if (f.creator && !people[f.creator]) f.creator = null;
  if (f.status && !STATUS[f.status]) f.status = null;
  if (!SORTS[f.sort]) f.sort = 'newest';
  if (f.type !== 'all' && !items.some((i) => i.template.id === f.type)) f.type = 'all';
  if (!['grid', 'list'].includes(f.layout)) f.layout = 'grid';
  const save = () => store.set('gallery:filters', { ...f, query: '' });

  // -------------------------------------------------------------------------
  // Header and view switch
  // -------------------------------------------------------------------------
  const body = h('div', { class: 'gal-body' });
  const viewTabs = h('nav', { class: 'segmented gal-views', 'aria-label': 'Gallery view' });
  const search = h('input', { type: 'search', class: 'gal-search-input', placeholder: 'Search titles, people, copy and briefs', 'aria-label': 'Search the gallery' });
  let searchTimer;
  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { f.query = search.value; if (f.query && f.view !== 'all') f.view = 'all'; draw(); }, 140);
  });
  cleanups.push(() => clearTimeout(searchTimer));
  const main = h('section', { class: 'gal' },
    h('div', { class: 'gal-inner' },
      h('header', { class: 'gal-head' },
        h('div', {},
          h('h1', { text: 'Gallery' }),
          h('p', { class: 'gal-lede', text: `${items.length} assets in ${collections.length} collections. Find a good one, open a copy, or remix it with your own brief.` })),
        h('span', { class: 'chip is-warning', title: data.$status }, h('span', { class: 'dot' }), 'Sample data')),
      h('div', { class: 'gal-top' }, viewTabs, h('label', { class: 'gal-search' }, icon('search', { size: 14 }), search)),
      body));

  // -------------------------------------------------------------------------
  // Sidebar: views, smart collections, collections, creators
  // -------------------------------------------------------------------------
  const sideBtn = (label, ic, count, onclick, isOn, title) => {
    const b = h('button', { type: 'button', class: 'side-link', title, onclick }, typeof ic === 'string' ? icon(ic) : ic, h('span', { class: 'grow', text: label }), count != null ? h('span', { class: 'side-count', text: String(count) }) : null);
    b.isOn = isOn;
    return b;
  };
  const sideLinks = [];
  const track = (b) => { sideLinks.push(b); return b; };
  const sideSection = (title, meta, links) => h('section', { class: 'sec' }, h('div', { class: 'sec-bar' }, h('span', { class: 'sec-head is-static' }, h('span', { class: 'sec-title', text: title }), h('span', { class: 'sec-meta', text: meta ?? '' }))), h('nav', { class: 'side-links' }, links));
  const side = [
    sideSection('Gallery', null, [
      ...VIEWS.map(([id, label, ic]) => track(sideBtn(label, ic, id === 'all' ? items.length : id === 'collections' ? collections.length : null, () => set({ view: id, collection: null, smart: null, mine: false }), () => f.view === id && !f.collection && !f.smart && !f.mine))),
      mineCount ? track(sideBtn('Yours', avatar(YOU, 'is-xs'), mineCount, () => set({ view: 'all', mine: true, collection: null, smart: null }), () => f.mine, 'Saved from Create in this browser')) : null,
    ].filter(Boolean)),
    sideSection('Smart collections', null, SMART.map((s) => track(sideBtn(s.label, s.icon, items.filter(s.rule).length, () => set({ view: 'all', smart: s.id, collection: null, mine: false }), () => f.smart === s.id, 'Files itself by rule')))),
    sideSection('Collections', String(collections.length), collections.map((c) => track(sideBtn(c.name, KIND_ICON[c.kind] ?? 'layout', items.filter((i) => i.collections.includes(c.id)).length, () => set({ view: 'collections', collection: c.id, smart: null, mine: false }), () => f.collection === c.id, `${c.kind}: ${c.description}`)))),
    sideSection('Creators', String(data.people.length), data.people.map((p) => track(sideBtn(p.name, avatar(p, 'is-xs'), items.filter((i) => i.creator === p.id).length, () => set({ view: 'all', creator: f.creator === p.id ? null : p.id, collection: null, smart: null, mine: false }), () => f.creator === p.id && f.view === 'all', `${p.title}, ${p.team}`)))),
  ];

  function set(patch) {
    Object.assign(f, patch);
    save();
    draw();
    main.querySelector('.gal-inner')?.scrollIntoView({ block: 'start' });
    main.scrollTop = 0;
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
      if (!item || !frame) continue;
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
    if (!bw || !bh) return;
    const pad = box.classList.contains('is-tight') ? 10 : 18;
    const tall = H / W > 1.4; // web pages: fit the width, show the top
    const s = tall ? (bw - pad * 2) / W : Math.min((bw - pad * 2) / W, (bh - pad * 2) / H);
    frame.style.width = `${W}px`;
    frame.style.height = `${H}px`;
    frame.style.transform = `scale(${s})`;
    frame.style.left = `${Math.round((bw - W * s) / 2)}px`;
    frame.style.top = tall ? `${pad}px` : `${Math.round((bh - H * s) / 2)}px`;
  }
  const ro = new ResizeObserver(() => body.querySelectorAll('.gal-thumb').forEach(fitThumb));
  ro.observe(body);
  cleanups.push(() => ro.disconnect());
  const mount = (root) => requestAnimationFrame(() => root.querySelectorAll('.gal-thumb').forEach((box) => { fitThumb(box); io.observe(box); }));

  // -------------------------------------------------------------------------
  // Pieces
  // -------------------------------------------------------------------------
  const statusChip = (item) => h('span', { class: `chip ${STATUS[item.status].cls}`, title: STATUS[item.status].help }, h('span', { class: 'dot' }), STATUS[item.status].label);
  const activate = (item) => ({ tabindex: '0', role: 'button', 'aria-label': `Open a copy of ${item.title} by ${item.person.name}`,
    onclick: (e) => { if (!e.target.closest('.gal-act')) ctx.openCopy(item); }, onkeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); ctx.openCopy(item); } } });
  const actions = (item) => h('span', { class: 'gal-acts' },
    h('button', { type: 'button', class: 'gal-act', title: 'Open a copy in the editor', onclick: () => ctx.openCopy(item) }, icon('cursor', { size: 13 }), h('span', { text: 'Open a copy' })),
    h('button', { type: 'button', class: 'gal-act is-ai', title: 'Start a new brief from this one: same format, your context', onclick: () => ctx.remix(item) }, icon('sparkles', { size: 13 }), h('span', { text: 'Remix' })));

  function thumb(item, cls = '') {
    return h('div', { class: `gal-thumb ${cls}`, 'data-item': item.id, 'data-template': item.template.id },
      h('div', { class: 'gal-frame' }, h('iframe', { title: `${item.title} preview`, tabindex: '-1', 'aria-hidden': 'true', loading: 'lazy' })),
      h('span', { class: 'gal-type' }, icon(item.tab?.icon ?? 'doc', { size: 13 }), item.template.schema.name),
      item.versions > 1 ? h('span', { class: 'gal-stack', title: `${item.versions} versions, stacked. Showing the latest.` }, icon('layout', { size: 12 }), `${item.versions} versions`) : null,
      item.featured ? h('span', { class: 'gal-pick', title: 'Picked by the brand team' }, icon('check', { size: 12 }), 'Pick') : null);
  }

  function card(item, { big = false } = {}) {
    return h('article', { class: `gal-card${big ? ' is-big' : ''}${item.versions > 1 ? ' is-stacked' : ''}`, ...activate(item) },
      thumb(item, big ? 'is-big' : ''),
      actions(item),
      h('div', { class: 'gal-info' },
        h('p', { class: 'gal-name', text: item.title }),
        h('div', { class: 'gal-person' }, avatar(item.person),
          h('span', { class: 'gal-person-text' }, h('span', { class: 'gal-person-name', text: item.person.name }), h('span', { class: 'gal-person-role', text: item.person.title }))),
        h('div', { class: 'gal-foot' }, statusChip(item),
          item.remixes ? h('span', { class: 'gal-remix', title: `Remixed ${item.remixes} times` }, icon('sparkles', { size: 12 }), String(item.remixes)) : null,
          h('span', { class: 'gal-score', title: 'Brand check score' }, String(item.ev.check.score)),
          h('span', { class: 'gal-date', title: new Date(item.createdAt).toLocaleString(), text: when(item.createdAt) }))));
  }

  function row(item) {
    return h('div', { class: 'gal-row', ...activate(item) },
      h('span', { class: 'tile' }, icon(item.tab?.icon ?? 'doc')),
      h('span', { class: 'gal-row-title' }, h('span', { class: 'gal-name', text: item.title }), h('span', { class: 'gal-row-kind', text: item.collections.map((c) => byCollection[c]?.name).filter(Boolean).join(', ') || item.template.schema.name })),
      h('span', { class: 'gal-person' }, avatar(item.person, 'is-sm'),
        h('span', { class: 'gal-person-text' }, h('span', { class: 'gal-person-name', text: item.person.name }), h('span', { class: 'gal-person-role', text: item.person.team }))),
      statusChip(item),
      h('span', { class: 'gal-score', text: String(item.ev.check.score) }),
      h('span', { class: 'gal-date', text: when(item.createdAt) }));
  }

  /** A horizontal shelf with a "See all" that opens the library filtered. */
  function shelf(title, sub, list, seeAll) {
    if (!list.length) return null;
    return h('section', { class: 'shelf' },
      h('div', { class: 'shelf-head' }, h('div', {}, h('h2', { text: title }), sub ? h('p', { class: 'muted', text: sub }) : null),
        seeAll ? h('button', { type: 'button', class: 'text-btn', onclick: seeAll }, `See all ${list.length}`, icon('chevronRight', { size: 14 })) : null),
      h('div', { class: 'shelf-track' }, list.slice(0, 8).map((i) => card(i))));
  }

  function collectionCard(c) {
    const list = items.filter((i) => i.collections.includes(c.id)).sort((a, b) => b.time - a.time);
    const contributors = [...new Set(list.map((i) => i.creator))].map((id) => people[id]).filter(Boolean);
    const formats = [...new Set(list.map((i) => i.template.id))];
    const review = list.filter((i) => i.status === 'review').length;
    return h('article', { class: 'col-card', tabindex: '0', role: 'button', 'aria-label': `Open the ${c.name} collection`,
      onclick: () => set({ view: 'collections', collection: c.id }), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); set({ view: 'collections', collection: c.id }); } } },
      h('div', { class: `col-mosaic n-${Math.min(4, list.length)}` }, list.slice(0, 4).map((i) => thumb(i, 'is-tight'))),
      h('div', { class: 'col-info' },
        h('p', { class: 'col-kind' }, icon(KIND_ICON[c.kind] ?? 'layout', { size: 12 }), c.kind),
        h('h3', { class: 'col-name', text: c.name }),
        h('p', { class: 'muted col-desc', text: c.description }),
        h('div', { class: 'col-foot' },
          h('span', { class: 'avatars' }, contributors.slice(0, 4).map((p) => avatar(p, 'is-sm'))),
          h('span', { class: 'col-formats', title: formats.map((id) => templates[id].schema.name).join(', ') }, formats.map((id) => icon(tabFor(id)?.icon ?? 'doc', { size: 13 }))),
          h('span', { class: 'grow' }),
          review ? h('span', { class: 'chip is-draft' }, h('span', { class: 'dot' }), `${review} in review`) : null,
          h('span', { class: 'muted', text: `${list.length} · ${when(list[0]?.createdAt ?? new Date().toISOString())}` }))));
  }

  // -------------------------------------------------------------------------
  // Views
  // -------------------------------------------------------------------------
  function showcase() {
    const picks = items.filter((i) => i.featured).sort((a, b) => b.time - a.time);
    const [hero, ...rest] = picks;
    const fresh = items.filter((i) => i.time >= weekAgo).sort((a, b) => b.time - a.time);
    const remixed = items.filter((i) => i.remixes).sort((a, b) => b.remixes - a.remixes);
    const yours = items.filter((i) => i.mine);
    const review = items.filter((i) => i.status === 'review');
    return h('div', { class: 'showcase' },
      hero ? h('section', { class: 'feature' },
        h('div', { class: 'shelf-head' }, h('div', {}, h('h2', { text: 'Brand team picks' }), h('p', { class: 'muted', text: 'Good examples to copy. Chosen by the brand team every week.' }))),
        h('div', { class: 'feature-grid' }, card(hero, { big: true }), h('div', { class: 'feature-side' }, rest.slice(0, 2).map((i) => card(i))))) : null,
      yours.length ? shelf('Yours', 'Saved from Create in this browser.', yours, () => set({ view: 'all', mine: true })) : null,
      shelf('Fresh this week', 'Newest first, from everyone.', fresh, () => set({ view: 'all', recent: true, status: null, smart: null })),
      shelf('Most remixed', 'Briefs other people keep starting from.', remixed, () => set({ view: 'all', sort: 'remixes', recent: false })),
      h('section', { class: 'shelf' },
        h('div', { class: 'shelf-head' }, h('div', {}, h('h2', { text: 'Collections' }), h('p', { class: 'muted', text: 'Campaigns, accounts, launches and events, as kits.' })),
          h('button', { type: 'button', class: 'text-btn', onclick: () => set({ view: 'collections', collection: null }) }, `See all ${collections.length}`, icon('chevronRight', { size: 14 }))),
        h('div', { class: 'shelf-track is-cols' }, collections.slice(0, 6).map(collectionCard))),
      shelf('Waiting on the brand team', 'Event, launch and pricing material in review.', review, () => set({ view: 'all', smart: 'review' })));
  }

  function collectionsView() {
    if (!f.collection) {
      return h('div', {},
        h('div', { class: 'col-grid' }, collections.map(collectionCard)),
        h('section', { class: 'shelf' },
          h('div', { class: 'shelf-head' }, h('div', {}, h('h2', { text: 'Smart collections' }), h('p', { class: 'muted', text: 'These file themselves by rule. No folders to keep tidy.' }))),
          h('div', { class: 'smart-grid' }, SMART.map((s) => {
            const n = items.filter(s.rule).length;
            return h('button', { type: 'button', class: 'smart', onclick: () => set({ view: 'all', smart: s.id }) }, icon(s.icon, { size: 16 }), h('span', { class: 'smart-name', text: s.label }), h('span', { class: 'smart-n', text: String(n) }));
          }))));
    }
    const c = byCollection[f.collection];
    const list = items.filter((i) => i.collections.includes(c.id)).sort((a, b) => b.time - a.time);
    const owner = people[c.owner];
    const groups = [...new Set(list.map((i) => i.template.id))];
    return h('div', { class: 'col-detail' },
      h('button', { type: 'button', class: 'text-btn', onclick: () => set({ collection: null }) }, icon('chevronLeft', { size: 14 }), 'All collections'),
      h('header', { class: 'col-head' },
        h('div', {},
          h('p', { class: 'col-kind' }, icon(KIND_ICON[c.kind] ?? 'layout', { size: 12 }), c.kind),
          h('h2', { text: c.name }),
          h('p', { class: 'muted', text: c.description }),
          owner ? h('p', { class: 'col-owner' }, avatar(owner, 'is-xs'), h('span', { text: `Owned by ${owner.name}` }), h('span', { class: 'muted', text: ` · ${list.length} assets · ${groups.length} formats` })) : null),
        h('button', { type: 'button', class: 'btn is-primary', title: 'Start a brief that makes this whole kit again, for your own account or campaign', onclick: () => ctx.remix({ title: c.name, brief: `${c.kind === 'Account' ? 'Account kit' : 'Campaign kit'} like “${c.name}”: ${groups.map((id) => templates[id].schema.name.toLowerCase()).join(', ')}`, template: { id: groups[0] }, formats: groups, person: owner ?? YOU, input: {} }) },
          icon('sparkles', { size: 14 }), h('span', { text: 'Remix this kit' }))),
      // Groups sit side by side when they're small (a kit is often one of each).
      h('div', { class: 'kit-groups' }, groups.map((id) => {
        const inGroup = list.filter((i) => i.template.id === id);
        return h('section', { class: 'kit-group', style: `--n: ${Math.min(inGroup.length, 4)}` },
          h('h3', { class: 'kit-h' }, icon(tabFor(id)?.icon ?? 'doc', { size: 14 }), h('span', { text: templates[id].schema.name }), h('span', { class: 'muted', text: String(inGroup.length) })),
          h('div', { class: 'gal-grid' }, inGroup.map((i) => card(i))));
      })));
  }

  // Filter toolbar for the library.
  const creatorBtn = h('button', { type: 'button', class: 'tool-btn gal-filter', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => menu(creatorBtn, [
    { label: 'Anyone', active: !f.creator, run: () => set({ creator: null }) },
    ...data.people.map((p) => ({ label: p.name, icon: avatar(p, 'is-xs'), hint: String(items.filter((i) => i.creator === p.id).length), active: f.creator === p.id, run: () => set({ creator: p.id }) })),
  ]) });
  const statusBtn = h('button', { type: 'button', class: 'tool-btn gal-filter', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => menu(statusBtn, [
    { label: 'Any status', active: !f.status && !f.recent, run: () => set({ status: null, recent: false }) },
    { label: 'This week', icon: 'notes', active: f.recent, run: () => set({ recent: !f.recent }) },
    ...Object.entries(STATUS).map(([id, s]) => ({ label: s.label, icon: h('span', { class: `status-dot ${s.cls}` }, h('span', { class: 'dot' })), active: f.status === id, run: () => set({ status: f.status === id ? null : id }) })),
  ]) });
  const sortBtn = h('button', { type: 'button', class: 'tool-btn gal-filter', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => menu(sortBtn, Object.entries(SORTS).map(([id, label]) => ({ label, active: f.sort === id, run: () => set({ sort: id }) })), { align: 'end' }) });
  const layoutToggle = h('div', { class: 'segmented gal-view', role: 'radiogroup', 'aria-label': 'Layout' },
    ['grid', 'list'].map((v) => h('button', { type: 'button', class: 'seg-item', role: 'radio', 'data-view': v, title: v === 'grid' ? 'Grid' : 'List', 'aria-label': v === 'grid' ? 'Grid' : 'List', onclick: () => set({ layout: v }) }, icon(v === 'grid' ? 'grid' : 'notes', { size: 14 }))));
  const clearAll = () => { search.value = ''; set({ type: 'all', creator: null, status: null, recent: false, query: '', smart: null, mine: false, collection: null }); };

  function library() {
    const q = f.query.trim().toLowerCase();
    const smart = SMART.find((s) => s.id === f.smart);
    const textOf = (i) => `${i.title} ${i.person.name} ${i.person.title} ${i.person.team} ${i.input.purpose ?? ''} ${i.brief ?? ''} ${i.template.schema.name} ${i.collections.map((c) => byCollection[c]?.name).join(' ')} ${JSON.stringify(i.input.slots ?? i.input.slides ?? '')}`.toLowerCase();
    const matchesBase = (i) => (!f.creator || i.creator === f.creator)
      && (!f.status || i.status === f.status)
      && (!f.recent || i.time >= weekAgo)
      && (!f.mine || i.mine)
      && (!smart || smart.rule(i))
      && (!q || textOf(i).includes(q));
    const base = items.filter(matchesBase);
    const shown = base.filter((i) => f.type === 'all' || i.template.id === f.type);
    const sorters = {
      newest: (a, b) => b.time - a.time,
      oldest: (a, b) => a.time - b.time,
      score: (a, b) => b.ev.check.score - a.ev.check.score || b.time - a.time,
      remixes: (a, b) => (b.remixes ?? 0) - (a.remixes ?? 0) || b.time - a.time,
      title: (a, b) => a.title.localeCompare(b.title),
    };
    shown.sort(sorters[f.sort] ?? sorters.newest);

    const types = [...new Set(items.map((i) => i.template.id))];
    const typeTabs = h('div', { class: 'gal-types', role: 'tablist', 'aria-label': 'Asset type' },
      h('button', { type: 'button', role: 'tab', class: `gal-tab${f.type === 'all' ? ' is-on' : ''}`, 'aria-selected': String(f.type === 'all'), onclick: () => set({ type: 'all' }) }, 'All', h('span', { class: 'gal-tab-n', text: String(base.length) })),
      ...types.map((id) => {
        const n = base.filter((i) => i.template.id === id).length;
        return h('button', { type: 'button', role: 'tab', class: `gal-tab${f.type === id ? ' is-on' : ''}${n ? '' : ' is-empty'}`, 'aria-selected': String(f.type === id), onclick: () => set({ type: id }) },
          icon(tabFor(id)?.icon ?? 'doc', { size: 14 }), templates[id].schema.name, h('span', { class: 'gal-tab-n', text: String(n) }));
      }));

    creatorBtn.replaceChildren(f.creator ? avatar(people[f.creator], 'is-xs') : icon('search', { size: 14 }), h('span', { text: f.creator ? people[f.creator].name : 'Creator' }), icon('chevronDown', { size: 12 }));
    creatorBtn.classList.toggle('is-set', !!f.creator);
    const statusLabel = [f.status ? STATUS[f.status].label : null, f.recent ? 'This week' : null].filter(Boolean).join(' · ') || 'Status';
    statusBtn.replaceChildren(f.status ? h('span', { class: `status-dot ${STATUS[f.status].cls}` }, h('span', { class: 'dot' })) : icon('shield', { size: 14 }), h('span', { text: statusLabel }), icon('chevronDown', { size: 12 }));
    statusBtn.classList.toggle('is-set', !!f.status || f.recent);
    sortBtn.replaceChildren(h('span', { text: SORTS[f.sort] }), icon('chevronDown', { size: 12 }));
    layoutToggle.querySelectorAll('.seg-item').forEach((b) => { const on = b.dataset.view === f.layout; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', String(on)); });

    const active = [
      smart ? [smart.label, () => set({ smart: null })] : null,
      f.mine ? ['Yours', () => set({ mine: false })] : null,
      q ? [`“${f.query.trim()}”`, () => { search.value = ''; set({ query: '' }); }] : null,
    ].filter(Boolean);
    const bar = h('div', { class: 'gal-bar' }, creatorBtn, statusBtn,
      active.map(([label, off]) => h('button', { type: 'button', class: 'filter-pill', title: 'Remove filter', onclick: off }, h('span', { text: label }), icon('x', { size: 12 }))),
      h('span', { class: 'grow' }), h('span', { class: 'gal-count', text: `${shown.length} of ${items.length}` }), sortBtn, layoutToggle);

    let results;
    if (!shown.length) {
      results = h('div', { class: 'gal-empty' }, icon('search', { size: 20 }), h('p', { text: 'Nothing matches these filters.' }),
        h('button', { type: 'button', class: 'btn', onclick: clearAll, text: 'Clear filters' }));
    } else if (f.layout === 'list') {
      results = h('div', { class: 'gal-list' },
        h('div', { class: 'gal-row gal-row-head', 'aria-hidden': 'true' }, h('span'), h('span', { text: 'Asset' }), h('span', { text: 'Creator' }), h('span', { text: 'Status' }), h('span', { text: 'Score' }), h('span', { text: 'Created' })),
        shown.map(row));
    } else if (f.sort === 'newest' || f.sort === 'oldest') {
      // Group by week so a long stream has landmarks.
      const groups = [...new Set(shown.map((i) => bucket(i.time)))];
      results = h('div', {}, groups.map((g) => h('section', { class: 'kit-group' }, h('h3', { class: 'kit-h' }, h('span', { text: g }), h('span', { class: 'muted', text: String(shown.filter((i) => bucket(i.time) === g).length) })),
        h('div', { class: 'gal-grid' }, shown.filter((i) => bucket(i.time) === g).map((i) => card(i))))));
    } else {
      results = h('div', { class: 'gal-grid' }, shown.map((i) => card(i)));
    }
    return h('div', { class: 'library' }, bar, typeTabs, results);
  }

  function draw() {
    viewTabs.replaceChildren(...VIEWS.map(([id, label]) => h('button', { type: 'button', class: `seg-item${f.view === id ? ' is-on' : ''}`, 'aria-pressed': String(f.view === id), text: label, onclick: () => set({ view: id, collection: null, smart: null, mine: false }) })));
    const content = f.view === 'showcase' ? showcase() : f.view === 'collections' ? collectionsView() : library();
    body.replaceChildren(content);
    mount(body);
    sideLinks.forEach((b) => b.setAttribute('aria-current', String(!!b.isOn())));
  }

  cleanups.push(registerCommands(() => [
    ...VIEWS.map(([id, label, ic]) => ({ group: 'Gallery', label: `Gallery: ${label}`, icon: ic, run: () => set({ view: id, collection: null, smart: null, mine: false }) })),
    ...SMART.map((s) => ({ group: 'Gallery', label: s.label, icon: s.icon, keywords: 'smart collection', run: () => set({ view: 'all', smart: s.id }) })),
    ...collections.map((c) => ({ group: 'Collections', label: c.name, icon: KIND_ICON[c.kind] ?? 'layout', keywords: `${c.kind} ${c.description}`, run: () => set({ view: 'collections', collection: c.id }) })),
    { group: 'Gallery', label: 'Clear gallery filters', icon: 'x', run: clearAll },
    ...data.people.map((p) => ({ group: 'Gallery', label: `Assets by ${p.name}`, icon: 'search', keywords: `${p.title} ${p.team}`, run: () => set({ view: 'all', creator: p.id }) })),
  ]));

  draw();
  return { main, side, cleanup: () => cleanups.forEach((fn) => fn()) };
}
