/**
 * Create: the AI-first front door. Say what you're making, dump your context,
 * and Brand Brain drafts it, shows its assumptions and sources, asks for what
 * it can't find, and takes follow-ups in plain language. The visual editor
 * (generator.js) is one click away for fine-tuning.
 *
 *   home      prompt box, context chips, starters, formats, "use it in chat"
 *   session   thread (left) + drafts (right), refine box, versions
 *
 * The drafting itself is composer.js (a rule-based stand-in for the model on
 * this static site). Everything is saved in localStorage, nothing is sent.
 */
import { h, setAt } from './form.js';
import { icon } from './icons.js';
import { hideToast, menu, modKey, registerCommands, store, toast } from './ui.js';
import { evaluateState, pageSize, renderState } from './engine.js';
import { AUDIENCE_LABEL, FORMATS, SUGGESTIONS, answer, compose, headlineOptions, questions, read, refine } from './composer.js';
import { slugify } from '../core/text.js';

// Starter briefs: SAMPLE notes about fictional accounts, so the flow can be tried in one click.
const STARTERS = [
  {
    label: 'One-pager from call notes',
    request: "One-pager for Northwind Bank's product team, following up on today's discovery call",
    context: [{ name: 'Granola · Northwind discovery call', text: `Discovery call, Northwind Bank (sample notes)
Attendees: Dana Ortiz (Director of Product), two PMs from the onboarding squad

- Digital account applications are up this year, but completion is flat
- The PM team can't see where applicants drop off in onboarding
- Every funnel question is a ticket to the data team, with a two-week wait
- They heard a peer bank saw 40% less time spent on ad hoc data requests

"We spend more time arguing about the numbers than fixing onboarding" — Dana Ortiz, Director of Product

Next step: working session with the PM team in January` }],
  },
  {
    label: 'Launch kit from a brief',
    request: 'Launch kit for Session Replay on mobile: social card, ad set and a landing page',
    context: [{ name: 'Launch brief · Session Replay mobile', text: `Launch brief (sample)
Session Replay now captures iOS and Android sessions.
Audience: product managers and mobile engineers.
Early beta customers report 35% faster bug triage on mobile.
Message: go from a drop in a chart to the session behind it, on any device.
CTA: See it on mobile` }],
  },
  {
    label: 'Office hours flyer',
    request: 'Flyer for analytics office hours',
    context: [{ name: 'Event details', text: `When: Thursdays, 12:00 to 1:30 PM
Where: 4th floor, Bayview room
Who: Anyone with a product question
- Build a funnel that shows exactly where users drop off
- Set up a retention chart your team will check every week
- Learn the three questions every product review should answer` }],
  },
  {
    label: 'Exec deck, no notes',
    request: 'Short deck for a CFO about experimentation',
    context: [],
  },
];

const PLACEHOLDERS = [
  "A one-pager for Northwind Bank's product team, from today's call notes…",
  'A launch kit for Session Replay on mobile: social, ads and a landing page…',
  'A flyer for analytics office hours next Thursday…',
  'A 6-slide deck for a CFO about experimentation…',
];

// Where "Send to" can deliver in the real deployment (through the chat app's connectors).
const DESTINATIONS = [
  { id: 'slack', label: 'Slack', icon: 'hash', field: 'Channel or person', placeholder: '#northwind-deal', how: 'Claude posts it with your Slack connector.' },
  { id: 'email', label: 'Email draft', icon: 'notes', field: 'To', placeholder: 'dana@northwind.example', how: 'Claude drafts the email with the file attached, for you to send.' },
  { id: 'drive', label: 'Google Drive', icon: 'export', field: 'Folder', placeholder: 'Northwind / Proposals', how: 'Saved through the Google Workspace MCP.' },
  { id: 'figma', label: 'Figma', icon: 'layout', field: 'File', placeholder: 'Q1 campaign', how: 'Placed as an editable frame with the Figma connector.' },
];

const MAX_BRIEFS = 30; // kept in this browser, all listed in Gallery → My assets
const SIDEBAR_BRIEFS = 6; // shown under Recent briefs

const words = (text) => (String(text).match(/\S+/g) ?? []).length;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const isTextFile = (f) => /\.(txt|md|markdown|csv|json|html?|vtt|srt|xml|yaml|yml)$/i.test(f.name) || /^text\//.test(f.type);

/**
 * @param {object} ctx { brand, env, channel, templates: {[id]: template}, tabForTemplate(id), standaloneEnv }
 */
export function create(ctx) {
  const { brand, env, channel, templates, standaloneEnv } = ctx;
  const cleanups = [];
  // A remix from the gallery starts a fresh brief, prefilled.
  const remixing = store.get('compose:remix');
  if (remixing) store.set('compose:remix', null);
  let session = remixing ? null : store.get('compose:session');
  let pending = []; // context chips on the home composer
  let focusId = null;
  let slide = 0;
  let fitOk = true;

  const main = h('section', { class: 'cr' });
  const recentList = h('div', { class: 'side-list' });
  const side = [h('div', { class: 'side-new' },
    h('a', { class: 'side-row is-new', href: '#create', onclick: (e) => { e.preventDefault(); newBrief(); } },
      h('span', { class: 'tile' }, icon('plus')), h('span', { class: 'side-text' }, h('span', { class: 'side-name', text: 'New brief' }), h('span', { class: 'side-sub', text: 'Describe it, paste your notes' })))),
  ];
  const recentSec = h('section', { class: 'sec side-recent' }, h('div', { class: 'sec-bar' }, h('span', { class: 'sec-head is-static' }, h('span', { class: 'sec-title', text: 'Recent briefs' }))), recentList);
  side.push(recentSec);

  // -------------------------------------------------------------------------
  // Home
  // -------------------------------------------------------------------------
  function home() {
    const chips = h('div', { class: 'cx-chips' });
    const area = h('textarea', { class: 'cx-input', rows: 3, placeholder: PLACEHOLDERS[0], 'aria-label': 'What are you making?' });
    let ph = 0;
    const phTimer = setInterval(() => { if (!area.value && document.activeElement !== area) { ph = (ph + 1) % PLACEHOLDERS.length; area.placeholder = PLACEHOLDERS[ph]; } }, 3800);
    cleanups.push(() => clearInterval(phTimer));

    const fileInput = h('input', { type: 'file', multiple: true, hidden: true, accept: '.txt,.md,.markdown,.csv,.json,.html,.vtt,.srt,.pdf,.docx', onchange: () => { addFiles([...fileInput.files]); fileInput.value = ''; } });
    let picked = remixing ? remixing.templates.map((t) => FORMATS.find((f) => f.template === t)?.id).filter(Boolean) : []; // explicit formats; empty = let Brand Brain decide
    if (remixing) area.value = remixing.request;
    // Formats are multi-select: checkboxes, and the menu stays open while you pick.
    const formatBtn = h('button', { type: 'button', class: 'cx-tool', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => menu(formatBtn, () => [
      { label: 'Decide from my request', icon: 'sparkles', active: !picked.length, run: () => { picked = []; drawFormat(); } },
      { heading: 'Or pick formats' },
      ...FORMATS.map((f) => ({ check: true, label: f.label, icon: f.icon, active: picked.includes(f.id), run: () => { const on = !picked.includes(f.id); picked = FORMATS.map((x) => x.id).filter((id) => (id === f.id ? on : picked.includes(id))); drawFormat(); } })),
    ]) });
    const drawFormat = () => formatBtn.replaceChildren(icon(picked.length ? FORMATS.find((f) => f.id === picked[0]).icon : 'sparkles', { size: 14 }),
      h('span', { text: picked.length ? picked.map((id) => FORMATS.find((f) => f.id === id).label).join(' + ') : 'Any format' }), icon('chevronDown', { size: 12 }));
    drawFormat();

    const addBtn = h('button', { type: 'button', class: 'cx-tool', title: 'Add notes, transcripts or briefs', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => menu(addBtn, [
      { label: 'Paste text…', icon: 'clipboard', run: () => pasteDialog() },
      { label: 'Upload a file…', icon: 'export', hint: '.md .txt', run: () => fileInput.click() },
      { heading: 'In Claude or ChatGPT' },
      { label: 'Granola, Gong, Slack, Drive', icon: 'hash', disabled: true, hint: 'via connectors', run: () => {} },
    ]) }, icon('plus', { size: 14 }), h('span', { text: 'Context' }));

    const submit = h('button', { type: 'submit', class: 'cx-send', title: 'Make it (Enter)', 'aria-label': 'Make it' }, icon('arrowUp', { size: 16 }));
    const chatBtn = h('button', { type: 'button', class: 'cx-tool', title: 'Run this in Claude or ChatGPT instead', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => menu(chatBtn, [
      { label: 'Copy for Claude, then open it', icon: 'sparkles', run: () => handOff('Claude', 'https://claude.ai/new') },
      { label: 'Copy for ChatGPT, then open it', icon: 'sparkles', run: () => handOff('ChatGPT', 'https://chatgpt.com/') },
      { label: 'How Brand Brain works in chat', icon: 'book', run: () => { location.hash = 'anywhere'; } },
    ], { align: 'end' }) }, h('span', { text: 'Open in' }), icon('chevronDown', { size: 12 }));

    const form = h('form', { class: 'cx', onsubmit: (e) => { e.preventDefault(); start(area.value, pending, picked); } },
      chips, area,
      h('div', { class: 'cx-bar' }, addBtn, formatBtn, h('span', { class: 'grow' }), chatBtn, submit),
      h('div', { class: 'cx-drop', 'aria-hidden': 'true' }, icon('export', { size: 20 }), h('span', { text: 'Drop notes, transcripts or briefs' })),
      fileInput);

    area.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
    });
    area.addEventListener('input', () => autosize(area));
    // Long pastes become a context chip, like attaching a document in a chat app.
    area.addEventListener('paste', (e) => {
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (text.length < 280 && text.split('\n').length < 5) return;
      e.preventDefault();
      addContext({ name: nameFor(text), text });
      toast('Added your paste as context. Click the chip to view or remove it.');
    });
    let dragDepth = 0;
    form.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; form.classList.add('is-dropping'); });
    form.addEventListener('dragover', (e) => e.preventDefault());
    form.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; form.classList.remove('is-dropping'); } });
    form.addEventListener('drop', (e) => { e.preventDefault(); dragDepth = 0; form.classList.remove('is-dropping'); addFiles([...e.dataTransfer.files]); });

    function addContext(c) { pending.push(c); drawChips(); }
    function drawChips() {
      chips.replaceChildren(...pending.map((c, i) => contextChip(c, () => { pending.splice(i, 1); drawChips(); }, () => viewContext(c, () => drawChips()))));
      chips.hidden = !pending.length;
    }
    async function addFiles(files) {
      for (const f of files) {
        if (!isTextFile(f)) { toast(`${f.name}: PDFs and Word files open in Claude or ChatGPT. Here, paste the text instead.`); continue; }
        if (f.size > 400_000) { toast(`${f.name} is too big for the prototype. Paste the part that matters.`); continue; }
        addContext({ name: f.name, text: await f.text() });
      }
    }
    function pasteDialog() {
      const name = h('input', { type: 'text', placeholder: 'Name (optional), e.g. Discovery call notes' });
      const text = h('textarea', { rows: 12, placeholder: 'Paste notes, a transcript, a PRD or an email thread' });
      const dialog = h('dialog', { class: 'dialog glass' },
        h('h2', { text: 'Add context' }),
        h('p', { class: 'muted', text: 'Brand Brain reads it for the account, the audience, quotes, numbers and details. It stays in this browser.' }),
        name, text,
        h('div', { class: 'row end' },
          h('button', { type: 'button', class: 'btn', text: 'Cancel', onclick: () => dialog.close() }),
          h('button', { type: 'button', class: 'btn is-primary', text: 'Add', onclick: () => { if (text.value.trim()) addContext({ name: name.value.trim() || nameFor(text.value), text: text.value }); dialog.close(); } })));
      showDialog(dialog, text);
    }
    function handOff(app, url) {
      const prompt = handoffPrompt(area.value, pending);
      if (!area.value.trim() && !pending.length) { area.focus(); toast('Say what you’re making first.'); return; }
      copy(prompt, `Copied your request and context for ${app}. Paste it there.`);
      window.open(url, '_blank', 'noopener');
    }

    const starters = h('div', { class: 'starters' }, h('span', { class: 'starters-label', text: 'Try' }),
      STARTERS.map((s) => h('button', { type: 'button', class: 'starter', title: s.request, onclick: () => start(s.request, structuredClone(s.context), []) },
        s.context.length ? icon('notes', { size: 14 }) : icon('sparkles', { size: 14 }), h('span', { text: s.label }))));

    const formatTiles = h('div', { class: 'fmt-grid' }, FORMATS.map((f) => {
      const tab = ctx.tabForTemplate(f.template);
      const t = templates[f.template];
      return h('a', { class: 'fmt', href: `#${tab?.id ?? f.tab}`, title: `Open the ${f.label.toLowerCase()} editor with a sample` },
        h('span', { class: 'tile' }, icon(f.icon)),
        h('span', { class: 'fmt-text' }, h('span', { class: 'fmt-name', text: f.label }), h('span', { class: 'fmt-sub', text: tab?.sub ?? '' })),
        t?.schema.status === 'preview' ? h('span', { class: 'badge', text: 'preview' }) : null);
    }));

    const anywhere = h('a', { class: 'anywhere-card', href: '#anywhere' },
      h('span', { class: 'aw-doors', 'aria-hidden': 'true' }, h('span', { text: 'Claude' }), h('span', { text: 'ChatGPT' }), h('span', { class: 'is-on', text: 'Here' })),
      h('span', { class: 'aw-text' }, h('strong', { text: 'Works where you already are' }), h('span', { class: 'muted', text: 'The same templates and checks run inside Claude and ChatGPT. See how' })),
      icon('chevronRight', { size: 16 }));

    const remixNote = remixing ? h('div', { class: 'remix-note' }, icon('sparkles', { size: 14 }),
      h('span', {}, 'Remixing ', h('strong', { text: `“${remixing.title}”` }), ` by ${remixing.by}. Same format and brief: edit it and add your own notes.`),
      h('button', { type: 'button', class: 'pill-x', 'aria-label': 'Clear the remix', onclick: (e) => { e.currentTarget.parentElement.remove(); area.value = ''; picked = []; drawFormat(); } }, icon('x', { size: 12 }))) : null;

    main.replaceChildren(h('div', { class: 'cr-home' },
      h('div', { class: 'cr-hero' },
        h('p', { class: 'eyebrow', text: 'Create' }),
        h('h1', { text: 'What are we making?' }),
        h('p', { class: 'cr-lede', text: 'Describe it and add your notes. Brand Brain writes it from approved messaging, checks it, and asks before it guesses.' })),
      remixNote, form, starters,
      h('div', { class: 'cr-more' },
        h('div', { class: 'cr-block' }, h('h2', { class: 'cr-h', text: 'Or start from a format' }), formatTiles),
        h('div', { class: 'cr-block' }, h('h2', { class: 'cr-h', text: 'Use it in chat' }), anywhere))));
    drawChips();
    autosize(area);
    requestAnimationFrame(() => { area.focus(); area.setSelectionRange(area.value.length, area.value.length); autosize(area); });
  }

  // -------------------------------------------------------------------------
  // Session
  // -------------------------------------------------------------------------
  function start(request, context, picked) {
    request = request.trim();
    if (!request && !context.length) { toast('Say what you’re making, or add some notes.'); main.querySelector('.cx-input')?.focus(); return; }
    if (!request) request = 'Make something from these notes';
    const analysis = read(request, context, brand);
    if (picked.length) { analysis.formats = picked; analysis.formatsAsked = true; }
    session = { id: Date.now().toString(36), request, context, analysis, overrides: {}, skipped: [], versions: [], messages: [], at: new Date().toISOString() };
    session.messages.push({ role: 'user', text: request, context: context.map((c) => ({ name: c.name, words: words(c.text) })) });
    pending = [];
    focusId = analysis.formats[0];
    commit('compose', { animate: true });
  }

  /** Save a version, add the AI's message, persist, draw. */
  function commit(kind, { text, animate = false, extra = {} } = {}) {
    session.versions.push({ analysis: structuredClone(session.analysis), overrides: structuredClone(session.overrides) });
    const v = session.versions.length - 1;
    const ds = drafts();
    session.messages.push({ role: 'ai', kind, version: v, text: text ?? summary(ds), trace: trace(ds), ...extra });
    if (!ds.some((d) => d.format.id === focusId)) focusId = ds[0]?.format.id;
    save();
    drawSession({ animate });
  }

  function save() {
    session.updatedAt = new Date().toISOString();
    store.set('compose:session', session);
    // The same brief run again replaces its older entry rather than listing twice.
    // Keep a long history (My assets in the gallery lists every brief); fall back
    // to a short one if the browser's storage is full of pasted notes.
    const recent = (store.get('compose:recent') ?? []).filter((r) => r.id !== session.id && r.request !== session.request);
    recent.unshift({ id: session.id, request: session.request, formats: session.analysis.formats, at: session.at, session });
    if (!store.set('compose:recent', recent.slice(0, MAX_BRIEFS))) store.set('compose:recent', recent.slice(0, SIDEBAR_BRIEFS));
    drawRecent();
  }

  /** Current drafts: compose, apply direct edits, evaluate. */
  function drafts() {
    return compose(session.analysis, brand).map((d) => {
      const template = templates[d.templateId];
      const input = structuredClone(d.input);
      for (const [path, value] of Object.entries(session.overrides[d.templateId] ?? {})) setAt(input, JSON.parse(path), value);
      return { ...d, input, template, ev: evaluateState(template, input, brand) };
    }).filter((d) => d.template);
  }

  const titleOf = (d) => (d.template.schema.kind === 'deck' ? d.input.deck.title : d.input.slots.target_name || d.input.slots.campaign || d.input.slots.headline || d.format.label);

  function summary(ds) {
    const a = session.analysis;
    const what = ds.length === 1 ? `a ${ds[0].format.label.toLowerCase()}` : `${ds.length} drafts: ${ds.map((d) => d.format.label.toLowerCase()).join(', ')}`;
    const forWho = a.target ? ` for ${a.target}` : '';
    const from = session.context.length ? 'approved messaging and your notes' : 'approved messaging';
    return `Here’s ${what}${forWho}, written from ${from}.${a.formatsAsked ? '' : ' You didn’t name a format, so I picked one.'}`;
  }

  function trace(ds) {
    const a = session.analysis;
    const m = brand.messaging;
    const out = [];
    if (session.context.length) out.push(`Read ${session.context.map((c) => c.name).join(', ')} (${plural(session.context.reduce((n, c) => n + words(c.text), 0), 'word')})`);
    out.push(`Matched approved messaging: ${m.products[a.product]?.name} · ${AUDIENCE_LABEL[a.persona]}${a.industry ? ` · ${m.industries[a.industry]?.name}` : ''}`);
    for (const d of ds) {
      if (d.template.schema.kind === 'deck') out.push(`Outlined ${plural(d.input.slides.length, 'slide')}: ${d.input.slides.map((s) => d.template.schema.layouts[s.layout]?.name ?? s.layout).join(' → ')}`);
    }
    out.push(`Brand check: ${ds.map((d) => `${d.format.label} ${d.ev.check.score}`).join(' · ')}`);
    return out;
  }

  // ---- thread -------------------------------------------------------------
  function drawSession({ animate = false } = {}) {
    cleanupsSession.forEach((fn) => fn());
    cleanupsSession = [];
    const ds = drafts();
    const focus = ds.find((d) => d.format.id === focusId) ?? ds[0];
    focusId = focus?.format.id;
    const qs = questions(session.analysis, ds, channel).filter((q) => !session.skipped.includes(q.id));

    const lastAi = session.messages.findLastIndex((m) => m.role === 'ai');
    const thread = h('div', { class: 'th-scroll' }, session.messages.map((msg, i) => message(msg, i === lastAi, ds, focus, qs, animate && i === lastAi)));
    const refineBox = refiner();
    const threadCol = h('aside', { class: 'th', 'aria-label': 'Conversation' },
      h('div', { class: 'th-head' },
        h('button', { type: 'button', class: 'tool-btn', title: 'Start a new brief', onclick: newBrief }, icon('plus', { size: 14 }), h('span', { text: 'New' })),
        h('span', { class: 'th-title', title: session.request, text: session.request }),
        h('span', { class: 'chip', title: 'Every change is saved as a version you can restore' }, `v${session.versions.length}`)),
      thread, refineBox);

    main.replaceChildren(h('div', { class: 'cr-session' }, threadCol, draftsPane(ds, focus, animate)));
    requestAnimationFrame(() => { thread.scrollTop = thread.scrollHeight; });
  }

  function message(msg, isLast, ds, focus, qs, animate) {
    if (msg.role === 'user') {
      return h('div', { class: 'msg is-user' },
        msg.context?.length ? h('div', { class: 'cx-chips' }, msg.context.map((c) => h('span', { class: 'cx-chip is-static' }, icon('notes', { size: 13 }), h('span', { class: 'cx-chip-name', text: c.name }), h('span', { class: 'cx-chip-meta', text: plural(c.words, 'word') })))) : null,
        h('p', { text: msg.text }));
    }
    const body = h('div', { class: 'msg is-ai' },
      h('div', { class: 'msg-who' }, h('span', { class: 'bb-mark', 'aria-hidden': 'true' }, icon('sparkles', { size: 12 })), h('span', { text: 'Brand Brain' }),
        !isLast && msg.version != null ? h('button', { type: 'button', class: 'text-btn', onclick: () => restore(msg.version), title: 'Go back to the drafts as they were after this message' }, `Restore v${msg.version + 1}`) : null));
    if (msg.trace?.length && (isLast || msg.kind === 'compose')) {
      const list = h('ol', { class: `trace${animate ? ' is-live' : ''}` }, msg.trace.map((t, n) => h('li', { style: `--n:${n}` }, icon('check', { size: 13 }), h('span', { text: t }))));
      body.append(list);
    }
    body.append(h('p', { class: 'msg-text', text: msg.text }));
    if (msg.headlines) {
      body.append(h('div', { class: 'opts' }, msg.headlines.map((o) => h('button', { type: 'button', class: 'opt-btn', disabled: !isLast, onclick: () => pickHeadline(o.text) },
        h('span', { class: 'opt-text', text: o.text }), h('span', { class: 'opt-from', text: o.from })))));
    }
    if (!isLast) return body;

    body.append(assumptions());
    if (qs.length) body.append(h('div', { class: 'qs' }, h('p', { class: 'qs-title', text: qs.some((q) => q.kind !== 'info') ? 'Before you share it' : 'Heads up' }), qs.map(questionCard)));
    if (focus) {
      body.append(h('details', { class: 'sources' },
        h('summary', {}, icon('book', { size: 13 }), h('span', { text: `Where the ${focus.format.label.toLowerCase()} came from` })),
        h('ul', {}, focus.sources.map((s) => h('li', {}, h('span', { class: 'src-part', text: s.part }), h('span', { class: 'src-from', text: s.from }))))));
    }
    return body;
  }

  function assumptions() {
    const a = session.analysis;
    const m = brand.messaging;
    const chip = (label, value, onclick, title) => {
      const b = h('button', { type: 'button', class: 'as-chip', title, 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => onclick(b) },
        h('span', { class: 'as-label', text: label }), h('span', { class: 'as-value', text: value }), icon('chevronDown', { size: 11 }));
      return b;
    };
    const change = (patch, said) => { Object.assign(session.analysis, patch); userSays(said); commit('change', { text: `Updated. ${said}.` }); };
    return h('div', { class: 'as', 'aria-label': 'Assumptions' },
      // Multi-select: tick as many as you like, the drafts update once when the menu closes.
      chip('Format', a.formats.map((id) => FORMATS.find((f) => f.id === id).label).join(', '), (b) => {
        let next = [...a.formats];
        menu(b, () => FORMATS.map((f) => ({ check: true, label: f.label, icon: f.icon, active: next.includes(f.id),
          run: () => {
            if (next.includes(f.id) && next.length === 1) return toast('Keep at least one format.');
            next = next.includes(f.id) ? next.filter((x) => x !== f.id) : [...next, f.id];
          } })), {
          onClose: () => {
            if (next.length === a.formats.length && next.every((x) => a.formats.includes(x))) return;
            next = FORMATS.map((f) => f.id).filter((id) => next.includes(id)); // keep a stable order
            focusId = next.includes(focusId) ? focusId : next[0];
            change({ formats: next, formatsAsked: true }, `Formats: ${next.map((x) => FORMATS.find((f2) => f2.id === x).label).join(', ')}`);
          },
        });
      }, 'What to make'),
      chip('Product', m.products[a.product]?.name.replace(/^Amplitude /, ''), (b) => menu(b, Object.entries(m.products).map(([id, p]) => ({ label: p.name, active: a.product === id, run: () => change({ product: id }, `Product: ${p.name}`) }))), a.productSure ? 'Found in your request' : 'A guess: your request didn’t name a product'),
      chip('Audience', AUDIENCE_LABEL[a.persona], (b) => menu(b, Object.keys(m.personas).map((id) => ({ label: AUDIENCE_LABEL[id] ?? m.personas[id].name, active: a.persona === id, run: () => change({ persona: id }, `Audience: ${AUDIENCE_LABEL[id]}`) }))), a.personaSure ? 'Found in your request' : 'A guess'),
      chip('Industry', a.industry ? m.industries[a.industry].name : 'Any', (b) => menu(b, [{ label: 'Any industry', active: !a.industry, run: () => change({ industry: null }, 'Industry: any') },
        ...Object.entries(m.industries).map(([id, x]) => ({ label: x.name, active: a.industry === id, run: () => change({ industry: id }, `Industry: ${x.name}`) }))])),
      a.formats.some((f) => f === 'one-pager' || f === 'deck')
        ? chip('For', a.target ?? 'Add account', () => promptText('Who is it for?', a.target ?? '', 'Northwind Bank', (v) => change({ target: v.trim() || null }, v.trim() ? `For ${v.trim()}` : 'No account name')))
        : null);
  }

  function questionCard(q) {
    const skip = h('button', { type: 'button', class: 'text-btn', text: q.kind === 'info' ? 'Dismiss' : 'Decide for me', onclick: () => { session.skipped.push(q.id); save(); drawSession(); } });
    if (q.kind === 'info') {
      return h('div', { class: `q is-${q.tone}` },
        h('p', { class: 'q-title' }, h('span', { class: 'dot' }), h('span', { text: q.title })),
        q.body ? h('p', { class: 'q-body', text: q.body }) : null,
        q.items ? h('ul', { class: 'q-items' }, q.items.map((t) => h('li', { text: t }))) : null,
        h('div', { class: 'q-actions' }, q.copy ? h('button', { type: 'button', class: 'btn is-sm', onclick: () => copy(q.copy, 'Copied. Paste it in the channel.') }, icon('clipboard', { size: 13 }), h('span', { text: q.copyLabel })) : null, skip));
    }
    if (q.kind === 'quote') {
      const name = h('input', { type: 'text', placeholder: 'Name' });
      const role = h('input', { type: 'text', placeholder: 'Role, company' });
      return h('form', { class: 'q', onsubmit: (e) => { e.preventDefault(); if (!name.value.trim()) return name.focus(); respond(q, { name: name.value, role: role.value }, `${name.value.trim()} said it`); } },
        h('p', { class: 'q-title', text: q.title }), h('blockquote', { class: 'q-quote', text: `“${q.quote}”` }),
        h('div', { class: 'q-row' }, name, role), h('div', { class: 'q-actions' }, h('button', { type: 'submit', class: 'btn is-sm is-primary', text: 'Add quote' }), skip));
    }
    const field = q.multiline ? h('textarea', { rows: 3, placeholder: q.placeholder }) : h('input', { type: 'text', placeholder: q.placeholder });
    return h('form', { class: 'q', onsubmit: (e) => { e.preventDefault(); if (!field.value.trim()) return field.focus(); respond(q, field.value, field.value.trim().split('\n')[0]); } },
      h('p', { class: 'q-title', text: q.title }), q.body ? h('p', { class: 'q-body', text: q.body }) : null,
      field, h('div', { class: 'q-actions' }, h('button', { type: 'submit', class: 'btn is-sm is-primary', text: 'Use this' }), skip));
  }

  function respond(q, value, said) {
    session.analysis = answer(session.analysis, q.id, value);
    userSays(said);
    commit('answer', { text: 'Thanks. I added it to the drafts.' });
  }
  function userSays(text) { session.messages.push({ role: 'user', text }); }

  function refiner() {
    const area = h('textarea', { class: 'rf-input', rows: 1, placeholder: 'Ask for a change: shorter, for their CFO, lead with the stat…', 'aria-label': 'Ask for a change' });
    const send = () => {
      const text = area.value.trim();
      if (!text) return;
      area.value = '';
      ask(text);
    };
    area.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
    area.addEventListener('input', () => autosize(area, 140));
    return h('div', { class: 'rf' },
      h('div', { class: 'rf-sugs' }, SUGGESTIONS.map((s) => h('button', { type: 'button', class: 'sug', text: s, onclick: () => ask(s) }))),
      h('div', { class: 'rf-box' }, area, h('button', { type: 'button', class: 'cx-send', title: 'Send (Enter)', 'aria-label': 'Send', onclick: send }, icon('arrowUp', { size: 15 }))));
  }

  function ask(text) {
    userSays(text);
    const out = refine(session.analysis, text, brand);
    if (out.showHeadlines) {
      const max = focusMax();
      const opts = headlineOptions(session.analysis, brand).filter((o) => o.text.length <= max).slice(0, 5);
      session.messages.push({ role: 'ai', kind: 'options', text: out.reply, headlines: opts });
      save();
      return drawSession();
    }
    if (!out.understood) {
      session.messages.push({ role: 'ai', kind: 'unknown', text: out.reply });
      save();
      return drawSession();
    }
    const hadEdits = Object.keys(session.overrides).length > 0;
    session.analysis = out.analysis;
    session.overrides = {};
    commit('refine', { text: out.reply + (hadEdits ? ' This replaced your direct edits; restore the previous version to get them back.' : '') });
  }

  function focusMax() {
    const d = drafts().find((x) => x.format.id === focusId);
    const def = d?.template.schema.kind === 'deck' ? d.template.schema.layouts.title.slots.title : d?.template.schema.slots.headline;
    return def?.maxChars ?? 64;
  }
  function pickHeadline(text) {
    session.analysis.explicit.headline = text;
    userSays(`Use “${text}”`);
    session.overrides = {};
    commit('refine', { text: 'Done. That headline is on every draft that has room for it.' });
  }
  function restore(v) {
    const ver = session.versions[v];
    session.analysis = structuredClone(ver.analysis);
    session.overrides = structuredClone(ver.overrides);
    userSays(`Restore v${v + 1}`);
    commit('restore', { text: `Restored v${v + 1}. Nothing is lost: the later versions are still in this thread.` });
  }

  // ---- drafts pane --------------------------------------------------------
  function draftsPane(ds, focus, animate) {
    if (!focus) return h('div', { class: 'dr' }, h('p', { class: 'loading', text: 'No drafts.' }));
    const tabs = ds.length > 1 ? h('div', { class: 'dr-tabs', role: 'tablist', 'aria-label': 'Drafts' }, ds.map((d) => h('button', { type: 'button', role: 'tab', class: `dr-tab${d === focus ? ' is-on' : ''}`, 'aria-selected': String(d === focus), onclick: () => { focusId = d.format.id; slide = 0; drawSession(); } },
      icon(d.format.icon, { size: 14 }), h('span', { text: d.format.label }), scoreChip(d)))) : null;

    const isDeck = focus.template.schema.kind === 'deck';
    const { W, H } = pageSize(focus.template.schema);
    const frame = h('iframe', { class: 'dr-frame', title: `${focus.format.label} draft`, style: `width:${W}px;height:${H}px` });
    const sizer = h('div', { class: 'dr-sizer' }, frame);
    const stage = h('div', { class: `dr-stage${animate ? ' is-live' : ''}` }, sizer);
    const fit = () => {
      const pad = 32;
      const bw = stage.clientWidth - pad * 2;
      const bh = stage.clientHeight - pad * 2;
      const tall = H / W > 1.4;
      const s = Math.max(0.05, tall ? bw / W : Math.min(bw / W, bh / H));
      frame.style.transform = `scale(${s})`;
      sizer.style.width = `${W * s}px`;
      sizer.style.height = `${H * s}px`;
    };
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    cleanupsSession.push(() => ro.disconnect());

    const meta = { title: titleOf(focus), mode: 'hub', channel, gate: focus.ev.gate, purpose: focus.input.purpose, fileBase: `${focus.templateId}-${slugify(titleOf(focus))}`, check: { score: focus.ev.check.score, pass: focus.ev.check.pass, issues: focus.ev.check.issues } };
    frame.srcdoc = renderState(focus.template, focus.ev, meta, env);
    fitOk = true;
    frame.addEventListener('load', () => { if (isDeck) frame.contentWindow.postMessage({ source: 'brand-brain-hub', type: 'goto', index: slide }, '*'); });
    activeFrame = { frame, draft: focus };

    const slides = isDeck ? focus.input.slides.length : 0;
    const deckNav = isDeck ? h('div', { class: 'tool-group' },
      h('button', { type: 'button', class: 'tool-btn icon-only', 'aria-label': 'Previous slide', title: 'Previous slide', onclick: () => goSlide(slide - 1, slides) }, icon('chevronLeft')),
      h('span', { class: 'dr-slide', text: `${slide + 1} / ${slides}` }),
      h('button', { type: 'button', class: 'tool-btn icon-only', 'aria-label': 'Next slide', title: 'Next slide', onclick: () => goSlide(slide + 1, slides) }, icon('chevronRight'))) : null;

    const issues = focus.ev.check.issues.filter((i) => i.level !== 'tip');
    const blocked = focus.ev.gate.blockExport ? `Export is blocked until the brand team reviews it. Ask in ${channel}.` : focus.ev.errors.length ? `Fix ${plural(focus.ev.errors.length, 'issue')} first.` : null;
    const exportBtn = h('button', { type: 'button', class: 'btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => menu(exportBtn, [
      { label: 'PDF', icon: blocked ? 'lock' : 'export', hint: blocked ? 'blocked' : null, run: () => (blocked ? toast(blocked) : printDraft(focus)) },
      { label: 'Editable HTML file', icon: 'download', run: () => downloadDraft(focus) },
      { label: 'Copy JSON for an AI chat', icon: 'clipboard', run: () => copy(JSON.stringify(focus.input, null, 2), 'Copied. Paste it into the MCP tool call or Import in the editor.') },
    ], { align: 'end' }) }, icon(blocked ? 'lock' : 'export', { size: 14 }), h('span', { text: 'Export' }));
    const sendBtn = h('button', { type: 'button', class: 'btn is-primary', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => menu(sendBtn, [
      ...DESTINATIONS.map((d) => ({ label: d.label, icon: d.icon, run: () => sendDialog(focus, d) })),
      { heading: 'Here' },
      { label: 'Save to the gallery', icon: 'grid', run: () => saveToGallery(focus) },
    ], { align: 'end' }) }, h('span', { text: 'Send to' }), icon('chevronDown', { size: 12 }));

    return h('section', { class: 'dr', 'aria-label': 'Drafts' },
      tabs,
      h('div', { class: 'dr-bar' },
        h('div', { class: 'dr-title' }, h('span', { class: 'dr-name', text: titleOf(focus) }), h('span', { class: 'dr-kind', text: `${focus.template.schema.name}${focus.template.schema.status === 'preview' ? ' · preview template' : ''}` })),
        deckNav,
        h('span', { class: 'grow' }),
        h('button', { type: 'button', class: 'btn', title: 'Open in the visual editor: every field, layouts and image swaps', onclick: () => editVisually(focus) }, icon('cursor', { size: 14 }), h('span', { text: 'Edit visually' })),
        exportBtn, sendBtn),
      stage,
      h('div', { class: 'dr-foot' },
        scoreChip(focus, true),
        focus.ev.gate.draft ? h('span', { class: 'chip is-draft', title: focus.ev.gate.triggered.map((g) => g.message).join(' ') }, h('span', { class: 'dot' }), focus.ev.gate.blockExport ? 'Needs review to export' : 'Draft until reviewed') : null,
        issues.length ? h('span', { class: 'dr-issues', title: issues.map((i) => i.message).join('\n') }, plural(issues.length, 'note')) : null,
        h('span', { class: 'grow' }),
        h('span', { class: 'dr-hint' }, icon('cursor', { size: 13 }), 'Click any text in the draft to edit it')));
  }

  let activeFrame = null;
  let cleanupsSession = [];
  function goSlide(i, n) {
    slide = Math.max(0, Math.min(n - 1, i));
    activeFrame?.frame.contentWindow?.postMessage({ source: 'brand-brain-hub', type: 'goto', index: slide }, '*');
    const label = main.querySelector('.dr-slide');
    if (label) label.textContent = `${slide + 1} / ${n}`;
  }

  // Direct edits in the preview are kept as overrides on top of the AI's draft.
  function onMessage(e) {
    if (!activeFrame || e.source !== activeFrame.frame.contentWindow || e.data?.source !== 'brand-brain') return;
    const msg = e.data;
    const d = activeFrame.draft;
    const isDeck = d.template.schema.kind === 'deck';
    if (msg.type === 'edit') {
      const path = [...(isDeck ? ['slides', msg.slide ?? slide, 'slots'] : ['slots']), ...msg.path.split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p))];
      (session.overrides[d.templateId] ??= {})[JSON.stringify(path)] = msg.value;
      save();
    } else if (msg.type === 'slide' && isDeck) {
      slide = msg.index;
      const label = main.querySelector('.dr-slide');
      if (label) label.textContent = `${slide + 1} / ${d.input.slides.length}`;
    } else if (msg.type === 'fit') {
      fitOk = msg.report?.ok !== false;
      main.querySelector('.dr-foot')?.classList.toggle('is-overflow', !fitOk);
    }
  }
  window.addEventListener('message', onMessage);
  cleanups.push(() => window.removeEventListener('message', onMessage));

  function scoreChip(d, long = false) {
    const pass = d.ev.check.pass;
    return h('span', { class: `chip ${pass ? 'is-ok' : 'is-warning'}`, title: `Brand check ${d.ev.check.score}/100` }, h('span', { class: 'dot' }), long ? `Brand check ${d.ev.check.score}` : String(d.ev.check.score));
  }

  // ---- actions ------------------------------------------------------------
  function editVisually(d) {
    const key = `state:${d.templateId}`;
    const before = store.get(key);
    store.set(key, structuredClone(d.input));
    store.set(`state-at:${d.templateId}`, new Date().toISOString());
    store.set('compose:return', { id: session.id, template: d.templateId });
    const tab = ctx.tabForTemplate(d.templateId);
    location.hash = tab?.id ?? d.format.tab;
    toast(`Opened the ${d.format.label.toLowerCase()} in the editor. Your brief is one click away in Create.`, { action: 'Undo', onAction: () => store.set(key, before) });
  }

  function render(d, mode, environment) {
    const meta = { title: titleOf(d), mode, channel, gate: d.ev.gate, purpose: d.input.purpose, generatedAt: new Date().toISOString(), fileBase: `${d.templateId}-${slugify(titleOf(d))}`, check: { score: d.ev.check.score, pass: d.ev.check.pass, issues: d.ev.check.issues } };
    return renderState(d.template, d.ev, meta, environment);
  }
  async function downloadDraft(d) {
    const html = render(d, 'standalone', await standaloneEnv());
    const a = h('a', { href: URL.createObjectURL(new Blob([html], { type: 'text/html' })), download: `${d.templateId}-${slugify(titleOf(d))}.html` });
    document.body.append(a);
    a.click();
    a.remove();
    toast('Downloaded an editable HTML file.');
  }
  async function printDraft(d) {
    const frame = h('iframe', { class: 'print-frame', 'aria-hidden': 'true', tabindex: '-1' });
    document.body.append(frame);
    frame.srcdoc = render(d, 'export', await standaloneEnv());
    frame.addEventListener('load', () => {
      toast('In the print dialog, choose “Save as PDF”.');
      setTimeout(() => { frame.contentWindow.print(); setTimeout(() => frame.remove(), 1000); }, 400);
    }, { once: true });
  }
  function sendDialog(d, dest) {
    const target = h('input', { type: 'text', placeholder: dest.placeholder });
    const note = h('textarea', { rows: 3, text: `${titleOf(d)}: ${d.format.label.toLowerCase()} made with Brand Brain (brand check ${d.ev.check.score}).` });
    const dialog = h('dialog', { class: 'dialog glass' },
      h('h2', { text: `Send to ${dest.label}` }),
      h('p', { class: 'muted', text: `${dest.how} This prototype can’t send anything, so it copies the instruction for Claude, where Brand Brain and your connectors are set up.` }),
      h('label', { class: 'dlg-field' }, h('span', { class: 'label', text: dest.field }), target),
      h('label', { class: 'dlg-field' }, h('span', { class: 'label', text: 'Message' }), note),
      d.ev.gate.blockExport ? h('p', { class: 'notice' }, icon('lock', { size: 14 }), h('span', { text: `Blocked: this needs a brand review first. Ask in ${channel}.` })) : null,
      h('div', { class: 'row end' },
        h('button', { type: 'button', class: 'btn', text: 'Cancel', onclick: () => dialog.close() }),
        h('button', { type: 'button', class: 'btn is-primary', disabled: d.ev.gate.blockExport, onclick: () => {
          const to = target.value.trim() || dest.placeholder;
          copy(`Using Brand Brain, export this ${d.format.label.toLowerCase()} as a PDF and send it to ${to} (${dest.label}) with this message: “${note.value.trim()}”\n\nBrand Brain input for ${d.template.schema.tool?.name ?? d.templateId}:\n\`\`\`json\n${JSON.stringify(d.input, null, 2)}\n\`\`\``, 'Copied. Paste it into Claude to send it.');
          dialog.close();
        } }, icon('clipboard', { size: 14 }), h('span', { text: 'Copy for Claude' }))));
    showDialog(dialog, target);
  }
  function saveToGallery(d) {
    const mine = store.get('gallery:mine') ?? [];
    mine.unshift({ id: `mine-${Date.now().toString(36)}`, template: d.templateId, title: titleOf(d), creator: 'you', createdAt: new Date().toISOString(), input: d.input, brief: session.request, campaign: session.analysis.target ?? null });
    store.set('gallery:mine', mine.slice(0, 40));
    toast('Saved to the gallery under Yours.', { action: 'Open', onAction: () => { location.hash = 'gallery'; } });
  }

  function newBrief() {
    session = null;
    store.set('compose:session', null);
    cleanupsSession.forEach((fn) => fn());
    cleanupsSession = [];
    activeFrame = null;
    home();
    drawRecent();
  }

  // ---- sidebar: recent briefs ---------------------------------------------
  function drawRecent() {
    const all = store.get('compose:recent') ?? [];
    const recent = all.slice(0, SIDEBAR_BRIEFS);
    recentSec.hidden = !all.length;
    const seeAll = h('a', { class: 'side-link side-more', href: '#gallery', onclick: () => store.set('gallery:filters', { ...(store.get('gallery:filters') ?? {}), view: 'mine' }) },
      icon('grid'), h('span', { class: 'grow', text: all.length > SIDEBAR_BRIEFS ? `All ${all.length} in My assets` : 'See them in My assets' }), icon('chevronRight', { size: 12 }));
    recentList.replaceChildren(...recent.map((r) => h('button', { type: 'button', class: `side-row${session?.id === r.id ? ' is-current' : ''}`, 'aria-current': String(session?.id === r.id), title: r.request, onclick: () => { session = r.session; focusId = session.analysis.formats[0]; slide = 0; store.set('compose:session', session); drawSession(); drawRecent(); } },
      h('span', { class: 'tile' }, icon(FORMATS.find((f) => f.id === r.formats[0])?.icon ?? 'doc')),
      h('span', { class: 'side-text' }, h('span', { class: 'side-name', text: r.request }), h('span', { class: 'side-sub', text: r.formats.map((id) => FORMATS.find((f) => f.id === id)?.label).join(', ') })))), seeAll);
  }

  cleanups.push(registerCommands(() => [
    { group: 'Create', label: 'New brief', icon: 'plus', run: newBrief },
    ...STARTERS.map((s) => ({ group: 'Create', label: `Try: ${s.label}`, icon: 'sparkles', keywords: s.request, run: () => start(s.request, structuredClone(s.context), []) })),
    ...(session ? SUGGESTIONS.map((s) => ({ group: 'Ask Brand Brain', label: s, icon: 'sparkles', run: () => ask(s) })) : []),
  ]));

  // ---- helpers ------------------------------------------------------------
  function contextChip(c, onRemove, onView) {
    return h('span', { class: 'cx-chip' },
      h('button', { type: 'button', class: 'cx-chip-main', title: 'View or edit', onclick: onView }, icon('notes', { size: 13 }), h('span', { class: 'cx-chip-name', text: c.name }), h('span', { class: 'cx-chip-meta', text: plural(words(c.text), 'word') })),
      h('button', { type: 'button', class: 'cx-chip-x', 'aria-label': `Remove ${c.name}`, title: 'Remove', onclick: onRemove }, icon('x', { size: 12 })));
  }
  function viewContext(c, after) {
    const text = h('textarea', { rows: 14, text: c.text });
    const dialog = h('dialog', { class: 'dialog glass' }, h('h2', { text: c.name }), text,
      h('div', { class: 'row end' }, h('button', { type: 'button', class: 'btn', text: 'Close', onclick: () => dialog.close() }),
        h('button', { type: 'button', class: 'btn is-primary', text: 'Save', onclick: () => { c.text = text.value; dialog.close(); after(); } })));
    showDialog(dialog, text);
  }
  function promptText(title, value, placeholder, done) {
    const input = h('input', { type: 'text', value, placeholder });
    const dialog = h('dialog', { class: 'dialog glass is-sm' },
      h('h2', { text: title }), input,
      h('div', { class: 'row end' }, h('button', { type: 'button', class: 'btn', text: 'Cancel', onclick: () => dialog.close() }),
        h('button', { type: 'button', class: 'btn is-primary', text: 'Update', onclick: () => { dialog.close(); done(input.value); } })));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); dialog.close(); done(input.value); } });
    showDialog(dialog, input);
  }

  // Draw the right screen: an open session, or home.
  if (session?.analysis) drawSession(); else home();
  drawRecent();
  return { main, side, cleanup: () => { cleanups.forEach((fn) => fn()); cleanupsSession.forEach((fn) => fn()); hideToast(); } };
}

// ---------------------------------------------------------------------------
function autosize(area, max = 320) {
  area.style.height = 'auto';
  area.style.height = `${Math.min(max, area.scrollHeight)}px`;
}
function nameFor(text) {
  const first = text.trim().split('\n')[0].replace(/^[#\s-]+/, '');
  return first.length > 42 ? `${first.slice(0, 40).trim()}…` : first || 'Pasted text';
}
function showDialog(dialog, focusEl) {
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  focusEl?.focus();
}
async function copy(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    toast(message);
  } catch {
    toast('Couldn’t reach the clipboard in this browser.');
  }
}
/** The request and context as one message for a chat app with the Brand Brain MCP connected. */
export function handoffPrompt(request, context) {
  return [
    `Use the Brand Brain tools to make this: ${request.trim() || 'something from the notes below'}`,
    'Write from approved messaging only, ask me before you invent anything (accounts, quotes, numbers), and run the brand check before you show me the draft.',
    ...context.map((c) => `\n--- ${c.name} ---\n${c.text.trim()}`),
  ].join('\n');
}
export { modKey };
