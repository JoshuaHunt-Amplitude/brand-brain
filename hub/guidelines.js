/**
 * Living brand guidelines. Everything here is read from the same files the
 * MCP server and templates use (tokens.json, voice-and-tone.md,
 * writing-rules.json, messaging.json, config, schemas), so a change there
 * updates every output AND this page.
 *
 * Two tools live inside the guidelines:
 *   Ask the brand   keyword search over the guidelines, answers cite a section
 *                   (in Claude, the model answers from get_brand_guidelines)
 *   Check my copy   the same brand checker that scores every asset
 *
 * Guidance marked SAMPLE (logo sizes, color proportions, the changelog) is
 * placeholder content for the prototype, like the voice guide itself.
 */
import { h } from './form.js';
import { icon } from './icons.js';
import { markdown } from './md.js';
import { store, toast } from './ui.js';
import { flattenTokens, resolveLiteral } from '../core/tokens.js';
import { checkDocument } from '../core/checker.js';
import { evaluateGates } from '../core/gates.js';
import { lissajousSvg } from '../core/graphics.js';
import { pageSize } from './engine.js';

export const GUIDE = [
  ['start', 'Overview', 'book'], ['voice', 'Voice and tone', 'quote'], ['words', 'Words and mechanics', 'type'],
  ['check', 'Check my copy', 'check'], ['messaging', 'Messaging', 'notes'], ['color', 'Color', 'palette'],
  ['type', 'Typography', 'type'], ['logo', 'Logo', 'sparkles'], ['imagery', 'Imagery and graphics', 'image'],
  ['templates', 'Templates and formats', 'layout'], ['gates', 'Review gates', 'shield'], ['changes', 'What changed', 'undo'],
];

// Do and don't pairs for each writing principle (SAMPLE, like the voice guide).
const PAIRS = [
  ['Find the drop-off in your signup funnel in minutes.', 'Best-in-class insights for data-driven decisions.'],
  ['Northwind’s team can see where applicants stall, and fix it this quarter.', 'Our platform offers powerful features for every team.'],
  ['Answers come in minutes. No ticket, no wait.', 'With our solution, teams that have previously had to wait on data requests can now, in many cases, get answers.'],
  ['Teams ship experiments faster.', 'Experiments can be shipped faster by teams.'],
  ['See every drop-off.', 'See every drop-off, and also unify your data and personalize journeys.'],
  ['3x faster time to insight (approved proof point).', '10x faster than anything else on the market.'],
];
const PROPORTION = [['color-gray-01', 'Paper', 58], ['color-gray-06', 'Ink', 24], ['color-core-amp-blue', 'Amp blue', 12], ['color-core-phosphor-blue', 'Phosphor', 3], ['color-core-phosphor-amber', 'Amber', 3]];
const PAIRINGS = [
  ['color.text.primary', 'color.surface.page', 'Body text on paper'],
  ['color.text.secondary', 'color.surface.page', 'Secondary text on paper'],
  ['color.text.muted', 'color.surface.page', 'Muted text on paper'],
  ['color.text.accent', 'color.surface.page', 'Blue links and eyebrows on paper'],
  ['color.text.on-accent', 'color.surface.accent', 'White on Amp blue'],
  ['color.text.inverse', 'color.surface.inverse', 'Paper on ink'],
  ['color.core.phosphor-blue', 'color.surface.accent-deep', 'Phosphor on deep blue'],
  ['color.core.amp-green', 'color.surface.page', 'Green on paper'],
];
const CHANGES = [
  ['Dec 2026', 'Templates', 'Social card, ad set, flyer and web page added as preview templates. Use them internally until the brand team approves them.'],
  ['Dec 2026', 'Writing rules', '“the Amplitude” added to the avoid list. Write “Amplitude”.'],
  ['Nov 2026', 'Messaging', 'Amplitude AI Agents added, with one sample proof point.'],
  ['Nov 2026', 'Review gates', 'Event material now blocks export until the brand team reviews it.'],
  ['Oct 2026', 'Color', 'Phosphor amber became the warning color in tools; it stays a highlight in assets.'],
];
const ASK_SUGGESTIONS = ['Can I use emoji?', 'How do I write numbers?', 'Our boilerplate', 'Which blue?', 'Event flyer', 'Headline case'];

/**
 * @param {object} ctx { brand, channel, tabForTemplate(id), entryFor(templateId), onSection(id) }
 */
export function guidelines(ctx) {
  const { brand, channel } = ctx;
  const { config } = brand;
  const m = brand.messaging;
  const rules = brand.rules;
  const tokens = flattenTokens(brand.tokensTree);
  const literal = (path) => resolveLiteral(tokens, path);
  const cleanups = [];
  const voiceMd = parseVoice(brand.voice);

  const block = (id, title, lede, ...children) => h('section', { id: `g-${id}`, class: 'g-section' },
    h('div', { class: 'g-sec-head' }, h('span', { class: 'g-num', text: String(GUIDE.findIndex(([g]) => g === id) + 1).padStart(2, '0') }), h('h2', { text: title })),
    lede ? h('p', { class: 'g-lede', text: lede }) : null, ...children);
  const sub = (text) => h('h3', { text });
  const card = (title, ...body) => h('article', { class: 'card' }, title ? h('h4', { text: title }) : null, ...body);
  const copyBtn = (value, label = 'Copy') => h('button', { type: 'button', class: 'copy-btn', title: `Copy ${value.length > 40 ? 'text' : value}`, onclick: () => copy(value) }, icon('clipboard', { size: 13 }), h('span', { text: label }));
  const dd = (kind, text) => h('div', { class: `dd is-${kind}` }, h('span', { class: 'dd-tag' }, icon(kind === 'do' ? 'check' : 'x', { size: 12 }), kind === 'do' ? 'Do' : 'Don’t'), h('p', { text }));

  // -------------------------------------------------------------------------
  // Overview + Ask the brand
  // -------------------------------------------------------------------------
  // Built on first search: it reads values (like product names) set up further down.
  let index = null;
  const askInput = h('input', { type: 'search', class: 'ask-input', placeholder: 'Ask the brand: “Can I use emoji?”, “What’s our boilerplate?”', 'aria-label': 'Ask the brand', autocomplete: 'off' });
  // Answers ease in instead of snapping:
  //   - the panel animates to its new height, so the page below glides rather than jumps
  //   - answers that still match stay where they are; only new ones fade up, one after another
  //   - "no answer" waits for a pause in typing; until then the last answers stay, dimmed
  const askCard = h('div', { class: 'ask-card' });
  const askList = h('div', { class: 'ask-list' }, askCard);
  const askPanel = h('div', { class: 'ask-panel', role: 'status', 'aria-live': 'polite' }, askList);
  let rows = new Map(); // answer key → its row, so a row that still matches is never rebuilt
  let topHit = null;
  let open = false;
  let askTimer = null;
  let noneTimer = null;
  let closeTimer = null;
  const fitPanel = () => { askPanel.style.height = open ? `${askList.offsetHeight}px` : '0px'; };
  const askRo = new ResizeObserver(fitPanel);
  askRo.observe(askList);
  cleanups.push(() => { askRo.disconnect(); clearTimeout(askTimer); clearTimeout(noneTimer); clearTimeout(closeTimer); });
  const setOpen = (next) => {
    clearTimeout(closeTimer);
    if (next === open) return;
    open = next;
    askPanel.classList.toggle('is-open', open);
    fitPanel();
    // Empty the panel only once it has eased shut.
    if (!open) closeTimer = setTimeout(() => { askCard.replaceChildren(); rows = new Map(); topHit = null; }, 360);
  };
  const enter = (el, i) => {
    el.classList.add('is-new');
    el.style.setProperty('--i', String(i));
    el.addEventListener('animationend', () => el.classList.remove('is-new'), { once: true });
    return el;
  };
  const showHits = (hits) => {
    const next = new Map();
    let fresh = 0;
    for (const hit of hits) {
      const key = `${hit.section}|${hit.title}|${hit.text}`;
      next.set(key, rows.get(key) ?? enter(h('button', { type: 'button', class: 'ask-hit', onclick: () => jump(hit.section) },
        h('span', { class: 'ask-sec', text: GUIDE.find(([g]) => g === hit.section)?.[1] ?? hit.section }),
        h('span', { class: 'ask-title', text: hit.title }),
        h('span', { class: 'ask-text', text: hit.text }),
        h('span', { class: 'ask-go', 'aria-hidden': 'true' }, icon('chevronRight', { size: 14 }))), fresh++));
    }
    const same = next.size === rows.size && [...next.keys()].every((k, i) => [...rows.keys()][i] === k);
    rows = next;
    topHit = hits[0];
    askCard.classList.remove('is-stale');
    if (!same) askCard.replaceChildren(...next.values());
    setOpen(true);
  };
  const showNone = () => {
    rows = new Map();
    topHit = null;
    askCard.classList.remove('is-stale');
    askCard.replaceChildren(enter(h('p', { class: 'ask-none' }, icon('search', { size: 14 }),
      h('span', { text: `Nothing in the guidelines answers that yet. Ask in ${channel}; in Claude, the model can reason from the full guidelines.` })), 0));
    setOpen(true);
  };
  const runAsk = (q, { now = false } = {}) => {
    clearTimeout(askTimer);
    clearTimeout(noneTimer);
    const go = () => {
      if (!q.trim()) return setOpen(false);
      index ??= buildIndex();
      const hits = search(index, q);
      if (hits.length) return showHits(hits);
      if (open && rows.size) askCard.classList.add('is-stale');
      noneTimer = setTimeout(showNone, now ? 0 : 650);
    };
    if (now) go(); else askTimer = setTimeout(go, 90);
  };
  askInput.addEventListener('input', () => runAsk(askInput.value));
  askInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && topHit) { e.preventDefault(); jump(topHit.section); }
    else if (e.key === 'ArrowDown' && rows.size) { e.preventDefault(); rows.values().next().value.focus(); }
    else if (e.key === 'Escape' && askInput.value) { e.preventDefault(); askInput.value = ''; runAsk('', { now: true }); }
  });
  // Arrow keys move between answers; Escape goes back to the box.
  askCard.addEventListener('keydown', (e) => {
    const list = [...askCard.querySelectorAll('.ask-hit')];
    const i = list.indexOf(document.activeElement);
    if (i < 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); list[i + 1]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); (list[i - 1] ?? askInput).focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); askInput.focus(); }
  });
  const ask = h('div', { class: 'ask' },
    h('label', { class: 'ask-box' }, icon('search', { size: 16 }), askInput),
    h('div', { class: 'ask-sugs' }, ASK_SUGGESTIONS.map((s) => h('button', { type: 'button', class: 'sug', text: s, onclick: () => { askInput.value = s; runAsk(s, { now: true }); } }))),
    askPanel);

  const whoWeSound = voiceMd.sections['Who we sound like']?.trim() ?? '';
  const overview = h('header', { id: 'g-start', class: 'g-head g-section is-first' },
    h('p', { class: 'eyebrow', text: 'Living guidelines' }),
    h('h1', { text: `${config.company} brand` }),
    h('p', { class: 'g-lede', text: 'Read live from the same files the MCP server and templates use. Change a token or a rule and every asset, and this page, follows.' }),
    ask,
    h('div', { class: 'glance' },
      h('article', { class: 'glance-card' }, h('p', { class: 'glance-k', text: 'Who we sound like' }), h('p', { class: 'glance-v', text: whoWeSound.split('\n').join(' ') })),
      h('article', { class: 'glance-card' }, h('p', { class: 'glance-k', text: 'In one line' }), h('p', { class: 'glance-v', text: m.company.oneLiner }), copyBtn(m.company.oneLiner)),
      h('article', { class: 'glance-card' }, h('p', { class: 'glance-k', text: 'Core colors' }),
        h('div', { class: 'glance-swatches' }, ['color.core.amp-blue', 'color.gray.06', 'color.gray.01'].map((p) => h('button', { type: 'button', class: 'mini-swatch', style: `background:${literal(p)}`, title: `Copy ${literal(p)}`, onclick: () => copy(literal(p)) }))),
        h('p', { class: 'glance-meta', text: 'Amp blue · Ink · Paper' })),
      h('article', { class: 'glance-card' }, h('p', { class: 'glance-k', text: 'Type' }), h('p', { class: 'glance-type', text: 'Aa' }), h('p', { class: 'glance-meta', text: 'Funnel Display · Inter · Kode Mono' }))),
    h('div', { class: 'for-ai' }, icon('sparkles', { size: 16 }),
      h('div', {}, h('strong', { text: 'AI tools read these too.' }), h('p', { class: 'muted', text: 'Claude and ChatGPT get them through the Brand Brain MCP server (get_brand_guidelines). For any other AI tool, copy them as one brief.' })),
      h('button', { type: 'button', class: 'btn', onclick: () => copy(aiBrief(), 'Copied the brand brief. Paste it at the top of any AI chat.') }, icon('clipboard', { size: 14 }), h('span', { text: 'Copy brand brief' }))));

  // -------------------------------------------------------------------------
  // Voice and tone
  // -------------------------------------------------------------------------
  const voice = block('voice', 'Voice and tone', 'Our voice stays the same everywhere. Our tone shifts with the reader and the moment.',
    sub('Principles'),
    h('div', { class: 'principles' }, voiceMd.principles.map((p, i) => h('article', { class: 'principle' },
      h('div', { class: 'principle-head' }, h('span', { class: 'principle-n', text: String(i + 1) }), h('h4', { text: p.title })),
      h('p', { class: 'muted', text: p.body }),
      PAIRS[i] ? h('div', { class: 'dd-pair' }, dd('do', PAIRS[i][0]), dd('dont', PAIRS[i][1])) : null))),
    sub('Tone by context'),
    h('div', { class: 'tones' }, voiceMd.tones.map((t) => h('article', { class: 'tone' },
      h('p', { class: 'tone-ctx', text: t.context }),
      h('p', { class: 'tone-how', text: t.tone }),
      t.example ? h('p', { class: 'tone-ex', text: t.example }) : h('p', { class: 'tone-ex is-empty', text: `Hand off to the brand team in ${channel}.` })))),
    sub('Density'),
    h('div', { class: 'density' },
      densityStat('One-pager', `${rules.density.document.idealWords[0]}–${rules.density.document.idealWords[1]}`, 'words', `max ${rules.density.document.maxWords}`),
      densityStat('Slide', `≤ ${rules.density.slide.idealWords[1]}`, 'words', `max ${rules.density.slide.maxWords} · ${rules.density.slide.maxBullets} bullets`),
      densityStat('Sentence', `≤ ${rules.density.document.maxSentenceWords}`, 'words', `${rules.density.slide.maxSentenceWords} on slides`),
      h('p', { class: 'muted density-note', text: (voiceMd.sections.Density ?? '').trim() })));

  // -------------------------------------------------------------------------
  // Words and mechanics
  // -------------------------------------------------------------------------
  const mech = h('div', { class: 'prose' });
  mech.innerHTML = markdown(voiceMd.sections.Mechanics ?? '');
  const banned = rules.bannedPhrases;
  const filter = h('input', { type: 'search', class: 'filter-input', placeholder: `Filter ${banned.length} phrases`, 'aria-label': 'Filter phrases' });
  const tbody = h('tbody');
  const drawBanned = () => {
    const q = filter.value.trim().toLowerCase();
    tbody.replaceChildren(...banned.filter((b) => !q || `${b.phrase} ${b.suggest}`.toLowerCase().includes(q)).map((b) => h('tr', {}, h('td', {}, h('span', { class: 'strike', text: b.phrase })), h('td', { text: b.suggest }))));
  };
  filter.addEventListener('input', drawBanned);
  drawBanned();
  const productNames = Object.entries(rules.productNames).filter(([k]) => !k.startsWith('$'));
  const correct = [...new Set(productNames.map(([, v]) => v))];
  const words = block('words', 'Words and mechanics', 'The checker enforces these on every asset, so they’re worth knowing by heart.',
    h('div', { class: 'g-cols' },
      h('div', {}, sub('Say this, not that'), filter, h('div', { class: 'table-wrap' }, h('table', { class: 'g-table' }, h('thead', {}, h('tr', {}, h('th', { text: 'Avoid' }), h('th', { text: 'Instead' }))), tbody))),
      h('div', {}, sub('Mechanics'), mech)),
    sub('Product names'),
    h('div', { class: 'names' }, correct.map((name) => h('div', { class: 'name' }, h('strong', { text: name }),
      h('span', { class: 'muted', text: `Not: ${productNames.filter(([, v]) => v === name).map(([k]) => k).filter((k) => k !== name.toLowerCase()).join(', ') || name.toLowerCase()}` })))),
    sub('Headline case'),
    h('div', { class: 'dd-pair is-wide' }, dd('do', 'Find the drop-off in your onboarding funnel'), dd('dont', 'Find The Drop-Off In Your Onboarding Funnel')),
    h('p', { class: 'muted chips-label', text: 'Capitalized mid-headline (names only):' }),
    h('div', { class: 'tag-row' }, rules.headlineCase.allowCapitalized.map((w) => h('span', { class: 'tag', text: w }))),
    sub('Automatic checks'),
    h('ul', { class: 'rule-list' }, rules.styleRules.map((r) => h('li', {}, h('span', { class: `chip ${r.level === 'warning' ? 'is-warning' : 'is-ok'}` }, h('span', { class: 'dot' }), r.level), h('span', { text: r.message })))));

  // -------------------------------------------------------------------------
  // Check my copy
  // -------------------------------------------------------------------------
  const SAMPLES = {
    'Off-brand': 'Our best-in-class, revolutionary platform lets teams leverage data-driven decisions!!! It is incredibly seamless and 40 percent faster.',
    'Event copy': 'Join us at our booth at the Fintech Summit to see how product teams find drop-off in onboarding.',
    'On-brand': 'Find where applicants drop out of onboarding. Product teams build their own funnels in minutes, without waiting on a data team.',
  };
  const copyArea = h('textarea', { class: 'check-input', rows: 6, placeholder: 'Paste a headline, an email or a whole page. Nothing leaves this browser.', 'aria-label': 'Copy to check' });
  const checkOut = h('div', { class: 'check-out', 'aria-live': 'polite' });
  let checkTimer;
  const runCheck = () => {
    const text = copyArea.value.trim();
    if (!text) { checkOut.replaceChildren(h('p', { class: 'muted', text: 'Results show here as you type.' })); return; }
    const result = checkDocument({ schema: { kind: 'document', slots: { copy: { type: 'text', label: 'Your copy' } } }, slots: { copy: text }, rules, messaging: m, config });
    const issues = result.issues.filter((i) => !/^This page has/.test(i.message));
    const gates = evaluateGates(config.reviewGates, { purpose: '', texts: [{ path: 'copy', slot: 'copy', text }], channel });
    const score = Math.max(0, 100 - issues.reduce((n, i) => n + (config.checker.weights[i.level] ?? 0), 0));
    checkOut.replaceChildren(
      h('div', { class: 'check-score' }, h('span', { class: `check-num ${score >= config.checker.passScore ? 'is-ok' : 'is-warning'}`, text: String(score) }),
        h('span', { class: 'muted', text: issues.length ? `${issues.length} thing${issues.length === 1 ? '' : 's'} to look at` : 'Reads on-brand' })),
      ...gates.triggered.map((g) => h('div', { class: 'check-issue is-draft' }, h('span', { class: 'dot' }), h('div', {}, h('strong', { text: g.label }), h('p', { text: g.message })))),
      ...issues.map((i) => h('div', { class: `check-issue is-${i.level}` }, h('span', { class: 'dot' }), h('div', {}, h('p', { text: i.message }), i.fix ? h('p', { class: 'muted', text: `Try: ${i.fix}` }) : null))));
  };
  copyArea.addEventListener('input', () => { clearTimeout(checkTimer); checkTimer = setTimeout(runCheck, 150); });
  cleanups.push(() => clearTimeout(checkTimer));
  runCheck();
  const check = block('check', 'Check my copy', 'The same checker that scores every asset in the hub and in Claude (check_copy). Use it on emails, posts and anything made outside Brand Brain.',
    h('div', { class: 'check-tool' },
      h('div', { class: 'check-left' }, copyArea, h('div', { class: 'ask-sugs' }, h('span', { class: 'muted', text: 'Try:' }), Object.entries(SAMPLES).map(([k, v]) => h('button', { type: 'button', class: 'sug', text: k, onclick: () => { copyArea.value = v; runCheck(); } })))),
      checkOut));

  // -------------------------------------------------------------------------
  // Messaging
  // -------------------------------------------------------------------------
  const productIds = Object.keys(m.products);
  let currentProduct = store.get('guide:product') ?? productIds[0];
  if (!m.products[currentProduct]) currentProduct = productIds[0];
  const productTabs = h('div', { class: 'segmented g-tabs', role: 'tablist', 'aria-label': 'Product' });
  const productBody = h('div', { class: 'product' });
  const drawProduct = () => {
    const p = m.products[currentProduct];
    productTabs.replaceChildren(...productIds.map((id) => h('button', { type: 'button', role: 'tab', class: `seg-item${id === currentProduct ? ' is-on' : ''}`, 'aria-selected': String(id === currentProduct), text: m.products[id].name.replace(/^Amplitude /, ''), onclick: () => { currentProduct = id; store.set('guide:product', id); drawProduct(); } })));
    productBody.replaceChildren(
      h('div', { class: 'product-line' }, h('p', { class: 'product-one', text: p.oneLiner }), copyBtn(p.oneLiner)),
      h('div', { class: 'vps' }, p.valueProps.map((v) => h('article', { class: 'vp' }, h('h4', { text: v.title }), h('p', { class: 'muted', text: v.body })))),
      h('div', { class: 'proofs' }, (p.proofPoints ?? []).map((pp) => h('div', { class: 'proof' },
        h('span', { class: 'proof-v', text: pp.value }), h('span', { class: 'proof-l', text: pp.label }),
        h('span', { class: 'proof-meta' }, pp.sample ? h('span', { class: 'chip is-warning' }, h('span', { class: 'dot' }), 'Sample') : h('span', { class: 'chip is-ok' }, h('span', { class: 'dot' }), 'Approved'), copyBtn(`${pp.value} ${pp.label}`))))));
  };
  drawProduct();
  const messaging = block('messaging', 'Messaging', 'What we say about each product, to whom. The AI writes only from here; numbers must be approved proof points.',
    h('p', { class: 'notice' }, icon('alert', { size: 15 }), h('span', { text: `${m.$status} Last updated ${m.lastUpdated}.` })),
    sub('The company'),
    h('div', { class: 'boiler' },
      h('div', {}, h('p', { class: 'boiler-k', text: 'One-liner' }), h('p', { class: 'boiler-v', text: m.company.oneLiner }), copyBtn(m.company.oneLiner)),
      h('div', {}, h('p', { class: 'boiler-k', text: 'Boilerplate' }), h('p', { class: 'boiler-v', text: m.company.boilerplate }), copyBtn(m.company.boilerplate))),
    sub('Products'), productTabs, productBody,
    sub('Personas'),
    h('div', { class: 'cards' }, Object.values(m.personas).map((p) => card(p.name, h('p', { text: p.angle }),
      h('p', { class: 'card-k', text: 'Cares about' }), h('p', { text: p.cares.join(' · ') }),
      h('p', { class: 'card-k', text: 'Pains' }), h('p', { text: p.pains.join(' · ') }),
      h('div', { class: 'tag-row' }, p.use.map((w) => h('span', { class: 'tag is-ok', text: w })), p.avoid.map((w) => h('span', { class: 'tag is-avoid', text: w })))))),
    sub('Industries'),
    h('div', { class: 'cards' }, Object.values(m.industries).map((i) => card(i.name, h('p', { text: i.context }),
      h('ul', { class: 'hooks' }, i.hooks.map((x) => h('li', { text: x }))),
      i.watchouts?.length ? h('p', { class: 'watch' }, icon('alert', { size: 13 }), h('span', { text: i.watchouts.join(' ') })) : null))));

  // -------------------------------------------------------------------------
  // Color
  // -------------------------------------------------------------------------
  const bigSwatch = (t) => {
    const value = literal(t.path);
    return h('button', { type: 'button', class: 'big-swatch', title: `Copy ${value}`, onclick: () => copy(value) },
      h('span', { class: 'big-color', style: `background: var(--${t.name})` }),
      h('span', { class: 'big-name', text: t.description || titleCase(t.path.split('.').pop()) }),
      h('span', { class: 'big-meta' }, h('span', { class: 'mono', text: value }), h('span', { class: 'mono muted', text: `--${t.name}` })));
  };
  const swatches = (prefix) => h('div', { class: 'swatches' }, tokens.filter((t) => t.type === 'color' && t.path.startsWith(prefix)).map((t) => {
    const value = literal(t.path);
    return h('button', { type: 'button', class: 'swatch', title: `Copy ${value}`, onclick: () => copy(value) }, h('div', { class: 'swatch-color', style: `background: var(--${t.name})` }),
      h('span', { class: 'swatch-cap' }, h('span', { class: 'swatch-name', text: t.path.replace(/^color\./, '') }), h('span', { class: 'swatch-value', text: value }),
        String(t.value).startsWith('{') ? h('span', { class: 'swatch-ref', text: `→ ${t.value.slice(1, -1).replace(/^color\./, '')}` }) : null));
  }));
  const core = tokens.filter((t) => t.type === 'color' && /^color\.core\.(amp|deep|phosphor)/.test(t.path));
  const color = block('color', 'Color', 'Paper and ink carry most of every page; Amp blue does the talking. Click any swatch to copy it.',
    sub('Core palette'), h('div', { class: 'big-swatches' }, core.map(bigSwatch)),
    sub('Proportion (sample guidance)'),
    h('div', { class: 'proportion' }, PROPORTION.map(([name, label, pct]) => h('div', { class: 'prop', style: `flex:${pct}; background: var(--${name})`, title: `${label} ${pct}%` },
      h('span', { class: `prop-label${['color-gray-01', 'color-core-phosphor-blue', 'color-core-phosphor-amber'].includes(name) ? ' is-dark' : ''}`, text: pct >= 10 ? `${label} ${pct}%` : '' })))),
    sub('Contrast pairs (WCAG 2.2, computed from tokens)'),
    h('div', { class: 'pairs' }, PAIRINGS.map(([fg, bg, label]) => {
      const ratio = contrast(literal(fg), literal(bg));
      const grade = ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'Large only' : 'Fails';
      return h('div', { class: 'pair' },
        h('div', { class: 'pair-demo', style: `background:${literal(bg)};color:${literal(fg)}` }, h('span', { class: 'pair-big', text: 'Aa' }), h('span', { text: 'Find the drop-off' })),
        h('div', { class: 'pair-meta' }, h('span', { text: label }), h('span', { class: `chip ${ratio >= 4.5 ? 'is-ok' : ratio >= 3 ? 'is-warning' : 'is-error'}` }, h('span', { class: 'dot' }), `${ratio.toFixed(2)} · ${grade}`)));
    })),
    sub('Roles: what templates use'), swatches('color.surface'), swatches('color.text'), swatches('color.graphic'),
    h('details', { class: 'g-more' }, h('summary', { text: 'Neutrals, status and interface colors' }),
      sub('Neutrals'), swatches('color.gray'), sub('Status'), swatches('color.status'), sub('Interface: hub and editor chrome only'), swatches('color.ui')));

  // -------------------------------------------------------------------------
  // Typography
  // -------------------------------------------------------------------------
  const typeRows = (group, scale) => h('div', { class: 'type-scale' }, tokens.filter((t) => t.path.startsWith(`type.${group}.`)).map((t) => h('div', { class: 'type-row' },
    h('span', { class: 'type-meta' }, h('span', { text: t.path.replace(`type.${group}.`, '') }), h('span', { class: 'muted mono', text: t.value })),
    h('span', { class: /display|title|stat|quote|headline|poster/.test(t.path) ? 'sample display' : 'sample', style: `font-size: calc(var(--${t.name}) * ${scale})`, text: /stat/.test(t.path) ? '40%' : 'Find the drop-off' }))));
  const family = (name, varName, role, sample) => h('article', { class: 'family' },
    h('p', { class: 'family-aa', style: `font-family: var(--${varName})`, text: 'Aa' }),
    h('div', {}, h('h4', { text: name }), h('p', { class: 'muted', text: role }), h('p', { class: 'family-sample', style: `font-family: var(--${varName})`, text: sample })));
  const type = block('type', 'Typography', 'Three families, each with one job. Templates set every size; these are the values they use.',
    h('div', { class: 'families' },
      family('Funnel Display', 'font-family-display', 'Headlines, stats, quotes', 'See where customers stall.'),
      family('Inter', 'font-family-body', 'Body, labels, UI', 'Product teams build their own funnels in minutes.'),
      family('Kode Mono', 'font-family-mono', 'Data labels, code, eyebrows in tools', 'event: onboarding_step_completed')),
    sub('Documents, actual size'), typeRows('doc', 1),
    h('details', { class: 'g-more' }, h('summary', { text: 'Slides and web pages' }), sub('Slides, shown at 40%'), typeRows('slide', 0.4), sub('Web, shown at 60%'), typeRows('web', 0.6)));

  // -------------------------------------------------------------------------
  // Logo
  // -------------------------------------------------------------------------
  const logo = (cls = '', style = '') => { const el = h('span', { class: `logo-art ${cls}`, style, 'aria-hidden': 'true' }); el.innerHTML = brand.logoSvg; return el; };
  const MISUSE = [['is-stretch', 'Don’t stretch or squash it'], ['is-recolor', 'Don’t use off-palette colors'], ['is-effect', 'Don’t add shadows or effects'], ['is-rotate', 'Don’t rotate it'], ['is-busy', 'Don’t place it on busy backgrounds'], ['is-outline', 'Don’t outline it']];
  const logoSec = block('logo', 'Logo', 'One wordmark, three backgrounds. Keep it clear, keep it flat. Sizes below are sample guidance.',
    h('div', { class: 'logo-bgs' },
      h('div', { class: 'logo-bg is-paper' }, logo(), h('span', { class: 'logo-cap', text: 'Ink on paper' })),
      h('div', { class: 'logo-bg is-blue' }, logo(), h('span', { class: 'logo-cap', text: 'White on Amp blue' })),
      h('div', { class: 'logo-bg is-ink' }, logo(), h('span', { class: 'logo-cap', text: 'Paper on ink' }))),
    h('div', { class: 'g-cols' },
      h('div', {}, sub('Clear space'), h('div', { class: 'clearspace' }, h('div', { class: 'cs-box' }, logo()), h('span', { class: 'cs-label', text: 'x = height of the “A”, on every side' }))),
      h('div', {}, sub('Minimum size'), h('div', { class: 'minsize' },
        h('div', {}, h('span', { class: 'min-num', text: '80px' }), h('span', { class: 'muted', text: 'Screens' })),
        h('div', {}, h('span', { class: 'min-num', text: '0.75in' }), h('span', { class: 'muted', text: 'Print' }))),
        h('p', { class: 'muted', text: 'Templates place the logo for you. Don’t add a second one.' }),
        h('a', { class: 'btn', href: '../brand/assets/amplitude-logo.svg', download: 'amplitude-logo.svg' }, icon('download', { size: 14 }), h('span', { text: 'Download SVG' })))),
    sub('Don’t'),
    h('div', { class: 'misuse' }, MISUSE.map(([cls, label]) => h('figure', { class: 'mis' }, h('div', { class: `mis-art ${cls}` }, logo()), h('figcaption', {}, icon('x', { size: 12 }), h('span', { text: label }))))));

  // -------------------------------------------------------------------------
  // Imagery and graphics
  // -------------------------------------------------------------------------
  const marks = [[3, 2], [5, 4], [1, 2], [3, 4]].map(([a, b]) => { const el = h('div', { class: 'mark' }); el.innerHTML = lissajousSvg({ a, b, stroke: 'currentColor', label: '' }); return h('figure', { class: 'mark-fig' }, el, h('figcaption', { class: 'mono muted', text: `a ${a} · b ${b}` })); });
  const imagery = block('imagery', 'Imagery and graphics', 'Show the product and the data. The AI can only choose from the approved library below.',
    sub('Approved images'),
    h('div', { class: 'imgs' }, brand.images.map((img) => h('figure', { class: 'img' }, h('img', { src: img.src, alt: img.alt, loading: 'lazy' }),
      h('figcaption', {}, h('strong', { class: 'mono', text: img.id }), h('span', { class: 'muted', text: img.useFor }), img.generated ? h('span', { class: 'chip is-warning' }, h('span', { class: 'dot' }), 'Placeholder art') : null)))),
    sub('The Lissajous mark'),
    h('p', { class: 'muted g-p', text: 'Our signature curve, drawn in code from the tokens. One per page or slide, never decoration on top of data.' }),
    h('div', { class: 'marks' }, marks),
    h('div', { class: 'dd-pair is-wide' }, dd('do', 'Real product UI, charts and the people who use them.'), dd('dont', 'Stock photos of people pointing at screens, or generated images of the product.')));

  // -------------------------------------------------------------------------
  // Templates and formats
  // -------------------------------------------------------------------------
  const templatesSec = block('templates', 'Templates and formats', `Every format Brand Brain makes, its size, and when to use it. Anything else: ask in ${channel}.`,
    h('div', { class: 'tpls' }, brand.manifest.templates.map((t) => {
      const tab = ctx.tabForTemplate(t.id);
      return h('article', { class: 'tpl' },
        h('div', { class: 'tpl-head' }, h('h4', { text: t.name }),
          h('span', { class: `chip ${t.status === 'available' ? 'is-ok' : 'is-warning'}`, title: t.status === 'preview' ? 'In the hub to try out. Not offered to chat apps until the brand team approves it.' : 'Approved. In the hub and in chat apps.' }, h('span', { class: 'dot' }), t.status === 'available' ? 'Approved' : 'Preview')),
        h('p', { class: 'tpl-size mono', text: sizeOf(t) }),
        t.summary ? h('p', { text: t.summary }) : null,
        t.useWhen ? h('p', { class: 'tpl-k' }, h('strong', { text: 'Use for ' }), t.useWhen) : null,
        t.notFor ? h('p', { class: 'tpl-k muted' }, h('strong', { text: 'Not for ' }), t.notFor) : null,
        h('div', { class: 'tpl-foot' }, h('span', { class: 'mono muted', text: t.tool }), tab ? h('a', { class: 'text-link', href: `#${tab.id}` }, 'Open editor', icon('chevronRight', { size: 14 })) : null));
    }),
    config.comingSoon.filter((c) => !brand.manifest.templates.some((t) => t.tool === c.tool)).map((c) => h('article', { class: 'tpl is-soon' }, h('h4', { text: c.name }), h('p', { class: 'mono muted', text: `${c.tool} (planned)` })))));

  // -------------------------------------------------------------------------
  // Review gates
  // -------------------------------------------------------------------------
  const gates = block('gates', 'Review gates', `These moments always involve the brand team. Matching assets get a DRAFT watermark, and some can’t be exported until reviewed. Ask in ${channel}.`,
    h('div', { class: 'gate-list' }, config.reviewGates.gates.map((g) => h('article', { class: 'gate' },
      h('div', { class: 'gate-head' }, h('h4', { text: g.label }), h('span', { class: `chip ${g.blockExport ? 'is-error' : 'is-draft'}` }, h('span', { class: 'dot' }), g.blockExport ? 'Export blocked' : 'Draft watermark')),
      h('p', { class: 'muted', text: g.message.replace('{channel}', channel) }),
      h('div', { class: 'tag-row' }, g.keywords.map((k) => h('span', { class: 'tag', text: k })))))));

  // -------------------------------------------------------------------------
  // What changed
  // -------------------------------------------------------------------------
  const changes = block('changes', 'What changed', 'Recent updates to the rules, messaging and templates. Sample entries for the prototype.',
    h('ol', { class: 'changelog' }, CHANGES.map(([when, area, text]) => h('li', {}, h('span', { class: 'cl-when mono', text: when }), h('span', { class: 'tag', text: area }), h('p', { text }))),
      h('li', {}, h('span', { class: 'cl-when mono', text: 'Owners' }), h('span', { class: 'tag', text: 'Brand team' }), h('p', {}, 'Questions or a change request? Ask in ', h('strong', { text: channel }), '.'))));

  const view = h('div', { class: 'guide' }, h('div', { class: 'guide-inner' }, overview, voice, words, check, messaging, color, type, logoSec, imagery, templatesSec, gates, changes));

  // Highlight the section you're reading in the sidebar.
  // Each callback only lists sections that changed, so keep the full set of
  // sections in the top band and pick the highest of those.
  const inBand = new Set();
  const spy = new IntersectionObserver((entries) => {
    entries.forEach((e) => (e.isIntersecting ? inBand.add(e.target) : inBand.delete(e.target)));
    const top = [...inBand].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
    if (top) ctx.onSection?.(top.id.replace('g-', ''));
  }, { root: null, rootMargin: '0px 0px -70% 0px' });
  requestAnimationFrame(() => view.querySelectorAll('.g-section').forEach((s) => spy.observe(s)));
  cleanups.push(() => spy.disconnect());

  function jump(id) { document.getElementById(`g-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  /** Searchable snippets: [section, title, text, extra keywords]. */
  function buildIndex() {
    const out = [];
    const add = (section, title, text, keys = '') => out.push({ section, title, text, hay: `${title} ${text} ${keys}`.toLowerCase() });
    voiceMd.principles.forEach((p) => add('voice', p.title, p.body));
    voiceMd.mechanics.forEach((line) => add('words', line.split(/[.:]/)[0].replace(/\*\*/g, ''), line.replace(/\*\*/g, ''), 'mechanics grammar punctuation'));
    rules.bannedPhrases.forEach((b) => add('words', `Avoid “${b.phrase}”`, b.suggest, 'banned avoid word phrase'));
    rules.styleRules.forEach((r) => add('words', r.id.replace(/-/g, ' '), r.message, r.id === 'no-emoji' ? 'emoji emojis' : r.id === 'word-percent' ? 'numbers percent numerals' : ''));
    add('words', 'Product names', correct.join(', '), 'product name spelling capital');
    add('messaging', 'Boilerplate', m.company.boilerplate, 'about us company description boilerplate');
    add('messaging', 'One-liner', m.company.oneLiner, 'tagline company one liner');
    Object.values(m.products).forEach((p) => add('messaging', p.name, `${p.oneLiner} ${p.valueProps.map((v) => v.title).join(', ')}.`, 'product value proof'));
    core.forEach((t) => add('color', titleCase(t.path.split('.').pop()), `${literal(t.path)} (--${t.name})`, 'color colour hex blue green amber palette'));
    add('color', 'Which blue', `Amp blue ${literal('color.core.amp-blue')} for accents and brand surfaces; deep blue ${literal('color.core.deep-blue')} behind it.`, 'blue primary brand color');
    add('type', 'Type families', 'Funnel Display for headlines, Inter for body text, Kode Mono for data and code.', 'font fonts typeface typography');
    add('type', 'Headline case', 'Sentence case for headlines, titles and buttons. Never Title Case or ALL CAPS.', 'capitalization capitals case title');
    add('logo', 'Logo use', 'Don’t stretch, recolor, rotate or add effects. Keep clear space equal to the height of the “A”.', 'logo wordmark');
    config.reviewGates.gates.forEach((g) => add('gates', g.label, g.message.replace('{channel}', channel), g.keywords.join(' ')));
    brand.manifest.templates.forEach((t) => add('templates', t.name, `${t.useWhen ?? ''} Not for: ${t.notFor ?? ''}`, `${t.id} format template`));
    return out;
  }

  function aiBrief() {
    return [`# ${config.company} brand brief (from Brand Brain)`, '', brand.voice.trim(), '', '## Avoid', ...rules.bannedPhrases.map((b) => `- "${b.phrase}" → ${b.suggest}`),
      '', '## Company', m.company.oneLiner, m.company.boilerplate,
      '', '## Products', ...Object.values(m.products).map((p) => `- ${p.name}: ${p.oneLiner}`),
      '', `Numbers must be approved proof points. Event, launch, pricing and competitive material needs a brand review (${channel}).`].join('\n');
  }

  return { main: view, side: [], cleanup: () => cleanups.forEach((fn) => fn()) };
}

// ---------------------------------------------------------------------------
function densityStat(label, value, unit, note) {
  return h('div', { class: 'dens' }, h('p', { class: 'dens-k', text: label }), h('p', { class: 'dens-v' }, h('strong', { text: value }), ` ${unit}`), h('p', { class: 'muted', text: note }));
}
const titleCase = (s) => s.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
function sizeOf(t) {
  if (t.kind === 'deck') return '1920 × 1080 · 16:9';
  if (!t.page) return '';
  const { W, H } = pageSize({ kind: t.kind, page: t.page });
  return `${t.page.width} × ${t.page.height}${/in$/.test(t.page.width) ? '' : ''} · ${W} × ${H}px`;
}
async function copy(text, message = `Copied ${text.length > 40 ? 'to the clipboard' : text}.`) {
  try { await navigator.clipboard.writeText(text); toast(message); } catch { toast('Couldn’t reach the clipboard in this browser.'); }
}

/** Search the index: word overlap, titles count double. */
function search(index, q) {
  const stop = new Set(['can', 'how', 'what', 'our', 'the', 'and', 'use', 'should', 'does', 'for', 'with', 'are', 'you', 'its', 'when', 'which', 'do', 'write', 'we']);
  const terms = q.toLowerCase().match(/[a-z0-9%]{2,}/g)?.filter((t) => !stop.has(t)).map((t) => t.replace(/s$/, '')) ?? [];
  if (!terms.length) return [];
  return index.map((e) => ({ ...e, score: terms.reduce((n, t) => n + (e.hay.includes(t) ? (e.title.toLowerCase().includes(t) ? 2 : 1) : 0), 0) }))
    .filter((e) => e.score > 0).sort((a, b) => b.score - a.score)
    // The same rule can be indexed from two files (voice doc and writing rules); show it once.
    .filter((e, i, all) => all.findIndex((o) => o.text.toLowerCase() === e.text.toLowerCase()) === i)
    .slice(0, 3);
}

/** Pull principles, mechanics and the tone table out of voice-and-tone.md. */
function parseVoice(md) {
  const sections = {};
  let current = null;
  for (const line of md.replace(/\r/g, '').split('\n')) {
    const head = /^##\s+(.+)$/.exec(line);
    if (head) { current = head[1].trim(); sections[current] = ''; continue; }
    if (current) sections[current] += `${line}\n`;
  }
  const principles = [];
  for (const block of (sections['Writing principles'] ?? '').split(/\n(?=\d+\.)/)) {
    const mm = /^\d+\.\s+\*\*(.+?)\*\*\s*([\s\S]*)$/.exec(block.trim());
    if (mm) principles.push({ title: mm[1].replace(/\.$/, ''), body: mm[2].replace(/\s+/g, ' ').trim() });
  }
  const mechanics = (sections.Mechanics ?? '').split(/\n(?=- )/).map((l) => l.replace(/^- /, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const tones = (sections['Tone by context'] ?? '').split('\n').filter((l) => /^\|/.test(l) && !/---/.test(l)).slice(1)
    .map((l) => l.split('|').slice(1, -1).map((c) => c.trim())).map(([context, tone, example]) => ({ context, tone, example: (example ?? '').replace(/^"|"$/g, '') }));
  return { sections, principles, mechanics, tones };
}

/** WCAG contrast ratio between two colors (hex or rgb/rgba over white). */
function contrast(a, b) {
  const lum = (c) => {
    const rgb = toRgb(c).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  };
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}
function toRgb(c) {
  const s = String(c).trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hex) { const v = hex[1].length === 3 ? hex[1].split('').map((x) => x + x).join('') : hex[1]; return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)); }
  const m = /rgba?\(([^)]+)\)/.exec(s);
  if (m) { const [r, g, b, al = 1] = m[1].split(',').map(Number); return [r, g, b].map((v) => Math.round(v * al + 255 * (1 - al))); }
  return [0, 0, 0];
}
