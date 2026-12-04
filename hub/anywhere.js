/**
 * "Works where you are": how Brand Brain shows up inside Claude and ChatGPT.
 *
 * The card itself is built (server/card.js) and works in Claude Desktop; this
 * page shows the whole idea, including tools that aren't built yet. The chat mockups are neutral
 * frames (no host logos); the asset card inside them is real: it's composed
 * and rendered by the same composer, engine and templates as the Create view.
 * The card follows the MCP Apps design guidance: one asset, at most two
 * actions, a handful of facts, editing in fullscreen, refinement in chat.
 */
import { h } from './form.js';
import { icon } from './icons.js';
import { evaluateState, pageSize, renderState } from './engine.js';
import { compose, read } from './composer.js';

const NOTES = `- Digital account applications are up this year, but completion is flat
- The PM team can't see where applicants drop off in onboarding
- Every funnel question is a ticket to the data team, with a two-week wait
"We spend more time arguing about the numbers than fixing onboarding" — Dana Ortiz, Director of Product`;

/** Tools the MCP server offers: today's, plus the ones this design adds. */
const TOOLS = [
  ['compose_asset', 'Request + context in, drafts + questions out. The front door for chat.', 'Inline card, or a carousel for kits', 'new'],
  ['generate_one_pager, generate_deck, …', 'Fill one template’s slots directly (one tool per template).', 'Inline card: Open and Export PDF', 'today'],
  ['check_copy', 'Brand-check any text: banned phrases, claims, case, length.', 'Inline checklist', 'today'],
  ['get_copy_brief · get_messaging · get_brand_guidelines', 'Give the model the rules and approved messaging before it writes.', 'None (model context)', 'today'],
  ['view_asset · save_asset_edits', 'Called by the card only (hidden from the model): load the editable asset, save edits as a new version and tell the model what changed.', 'Fullscreen editor', 'today'],
  ['export_asset', 'The PDF, downloaded through the chat app. Card only for now; PNG and handing files to Slack or Drive come next.', 'A download', 'today'],
  ['find_assets', 'Search the gallery: “decks Priya made for banks”.', 'Carousel, 3 to 8 cards', 'new'],
  ['request_brand_review', 'Send a gated asset to the brand team.', 'Inline status', 'today'],
];

const RULES = [
  ['One asset per card', 'A launch kit becomes a carousel of 3 to 8 cards with one action each.'],
  ['Two actions, no more', 'Open (fullscreen editor) and Export. Everything else is a sentence in the chat.'],
  ['Four facts', 'Format, brand check, status, version. Details live in fullscreen.'],
  ['Ask in the chat, not the card', 'Missing account names, quotes or dates are questions in the assistant’s message.'],
  ['Skeleton, then the asset', 'Show the page shape while it drafts, with status text like “Drafting from approved messaging…”.'],
  ['Host chrome, brand content', 'The card frame uses the host’s fonts and colors. Only the asset itself is on-brand.'],
  ['Deliver through the host', 'Brand Brain makes the file. Slack, Drive and email connectors in Claude or ChatGPT send it.'],
  ['Edits flow back', 'Changes made in fullscreen are reported to the model, so “now make it shorter” starts from the edited version.'],
];

export function anywhere(ctx) {
  const { brand, env, templates } = ctx;
  const cleanups = [];

  // Two real drafts: the first answer, and the refined one ("for their CFO").
  const a1 = read("One-pager for Northwind Bank's product team from my call notes", [{ name: 'Granola · Northwind call', text: NOTES }], brand);
  const a2 = { ...structuredClone(a1), persona: 'executive', options: { ...a1.options, short: true, leadWithStat: true } };
  const draft = (a) => {
    const d = compose(a, brand)[0];
    const template = templates[d.templateId];
    return { ...d, template, ev: evaluateState(template, d.input, brand) };
  };
  const v1 = draft(a1);
  const v2 = draft(a2);

  function preview(d, className = '') {
    const { W, H } = pageSize(d.template.schema);
    const frame = h('iframe', { title: 'Draft preview', tabindex: '-1', 'aria-hidden': 'true', style: `width:${W}px;height:${H}px` });
    const box = h('div', { class: `aw-preview ${className}` }, frame);
    frame.srcdoc = renderState(d.template, d.ev, { title: d.input.slots?.target_name ?? 'Draft', mode: 'export', channel: ctx.channel, gate: d.ev.gate }, env);
    const ro = new ResizeObserver(() => {
      const s = Math.min(box.clientWidth / W, box.clientHeight / H);
      frame.style.transform = `scale(${s})`;
      frame.style.left = `${(box.clientWidth - W * s) / 2}px`;
      frame.style.top = `${(box.clientHeight - H * s) / 2}px`;
    });
    ro.observe(box);
    cleanups.push(() => ro.disconnect());
    return box;
  }

  /** The inline card as it would render inside the chat (an MCP App UI resource). */
  function card(d, { version, status, sent }) {
    return h('div', { class: 'aw-card' },
      preview(d, 'is-card'),
      h('div', { class: 'aw-card-body' },
        h('p', { class: 'aw-card-title', text: `${d.input.slots.target_name ?? 'Draft'} · ${d.template.schema.name}` }),
        h('dl', { class: 'aw-facts' },
          h('div', {}, h('dt', { text: 'Brand check' }), h('dd', { text: String(d.ev.check.score) })),
          h('div', {}, h('dt', { text: 'Status' }), h('dd', { text: status })),
          h('div', {}, h('dt', { text: 'Version' }), h('dd', { text: version }))),
        sent ? h('p', { class: 'aw-sent' }, icon('check', { size: 13 }), h('span', { text: sent })) : null,
        h('div', { class: 'aw-card-actions' },
          h('span', { class: 'aw-btn', text: 'Open' }),
          h('span', { class: 'aw-btn is-quiet', text: 'Export PDF' }))));
  }

  const bubble = (who, ...children) => h('div', { class: `aw-msg is-${who}` }, ...children);
  const callout = (n, title, text) => h('li', { class: 'aw-note' }, h('span', { class: 'aw-n', text: String(n) }), h('div', {}, h('strong', { text: title }), h('p', { text })));

  const chat = h('div', { class: 'aw-chat', 'aria-label': 'Mockup of a chat with Brand Brain connected' },
    h('div', { class: 'aw-chat-bar' }, h('span', { class: 'aw-dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('span', { text: 'Claude or ChatGPT, with Brand Brain connected' })),
    h('div', { class: 'aw-chat-body' },
      bubble('user', h('span', { class: 'aw-attach' }, icon('notes', { size: 13 }), 'Granola · Northwind call'), h('p', { text: 'Turn my Northwind call notes into a one-pager for their product team.' })),
      bubble('ai',
        h('p', { class: 'aw-tool' }, h('span', { class: 'aw-tool-dot' }), 'Used Brand Brain: compose_asset'),
        h('p', { text: 'Here’s a draft from approved messaging and your notes. I used Dana’s quote and left out anything I couldn’t source.' }),
        card(v1, { version: 'v1', status: 'Ready to share' })),
      bubble('user', h('p', { text: 'Make it for their CFO, lead with a number, and post it in #northwind-deal.' })),
      bubble('ai',
        h('p', { class: 'aw-tool' }, h('span', { class: 'aw-tool-dot' }), 'Used Brand Brain: compose_asset, export_asset · Slack: send_message'),
        h('p', { text: 'Rewrote it for an executive buyer: shorter, and it now opens with an approved proof point. Posted the PDF in #northwind-deal.' }),
        card(v2, { version: 'v2', status: 'Ready to share', sent: 'Sent to #northwind-deal' }))),
    h('div', { class: 'aw-chat-input' }, h('span', { text: 'Reply…' })));

  const full = h('div', { class: 'aw-full', 'aria-label': 'Mockup of the fullscreen editor inside a chat app' },
    h('div', { class: 'aw-chat-bar' }, h('span', { class: 'aw-dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('span', { text: 'Fullscreen, opened from the card' })),
    h('div', { class: 'aw-full-body' },
      h('div', { class: 'aw-full-canvas' }, preview(v2, 'is-full')),
      h('aside', { class: 'aw-full-side' },
        h('p', { class: 'aw-side-h', text: 'Brand check' }),
        h('p', { class: 'aw-score' }, h('strong', { text: String(v2.ev.check.score) }), h('span', { class: 'muted', text: ' / 100' })),
        h('p', { class: 'aw-side-h', text: 'Click text to edit' }),
        h('p', { class: 'muted', text: 'Swap images from the approved library. Every change is reported back to the chat.' }),
        h('p', { class: 'aw-side-h', text: 'Actions' }),
        h('span', { class: 'aw-btn', text: 'Export PDF' }), h('span', { class: 'aw-btn is-quiet', text: 'Done' }))),
    h('div', { class: 'aw-chat-input' }, h('span', { text: 'Ask for a change…' })));

  const doors = h('div', { class: 'aw-flow' },
    h('div', { class: 'aw-doors' },
      ['Claude', 'ChatGPT', 'Brand Brain site'].map((name, i) => h('div', { class: 'aw-door' },
        h('span', { class: 'aw-door-n', text: `0${i + 1}` }), h('strong', { text: name }),
        h('span', { class: 'muted', text: ['MCP App: cards in the chat, editor in fullscreen', 'Apps SDK: the same MCP server and card', 'Dump context, browse the gallery, fine-tune'][i] })))),
    h('div', { class: 'aw-arrow', 'aria-hidden': 'true' }, icon('chevronRight', { size: 18 })),
    h('div', { class: 'aw-core' },
      h('strong', { text: 'One Brand Brain server' }),
      h('ul', {}, ['Templates (locked layouts)', 'Approved messaging and proof points', 'Brand check and review gates', 'Generation log → the gallery'].map((t) => h('li', { text: t })))),
    h('div', { class: 'aw-arrow', 'aria-hidden': 'true' }, icon('chevronRight', { size: 18 })),
    h('div', { class: 'aw-out' },
      h('strong', { text: 'Out the other side' }),
      h('ul', {}, ['PDF, PNG, editable HTML', 'Slack, email, Google Drive (Workspace MCP)', 'Figma, for the design team', 'The gallery, with who made it'].map((t) => h('li', { text: t })))));

  const main = h('div', { class: 'aw' }, h('div', { class: 'aw-inner' },
    h('header', { class: 'aw-head' },
      h('p', { class: 'eyebrow', text: 'Concept' }),
      h('h1', { text: 'One brain, three doors' }),
      h('p', { class: 'aw-lede', text: 'Most people will never open this site. They’ll ask Claude or ChatGPT for a one-pager, and Brand Brain answers inside the conversation, with the same templates, messaging and checks. This site is the third door: for dumping context, browsing what others made, and fine-tuning.' })),
    doors,
    h('section', { class: 'aw-sec' },
      h('div', { class: 'aw-sec-head' }, h('p', { class: 'aw-k', text: '01' }), h('h2', { text: 'In the conversation' }), h('p', { class: 'muted', text: 'The drafts below are real: composed and rendered by the same engine as Create.' })),
      h('div', { class: 'aw-split' }, chat,
        h('ol', { class: 'aw-notes' },
          callout(1, 'The model calls compose_asset', 'With the request and the attached notes. Brand Brain writes from approved messaging and returns drafts plus questions.'),
          callout(2, 'The card is an MCP App', 'A UI resource rendered in the chat, in Claude and in ChatGPT. One asset, four facts, two actions.'),
          callout(3, 'Refine by talking', '“For their CFO” is a chat message. The model calls the tool again and a new card appears: v2, with v1 still above it.'),
          callout(4, 'The host delivers', 'Brand Brain exports the PDF. The chat app’s own Slack connector posts it, with the user’s permissions.')))),
    h('section', { class: 'aw-sec' },
      h('div', { class: 'aw-sec-head' }, h('p', { class: 'aw-k', text: '02' }), h('h2', { text: 'Fullscreen for hands-on edits' }), h('p', { class: 'muted', text: 'Open on the card expands it. Direct edits happen here; the chat input stays underneath for anything you’d rather ask for.' })),
      full),
    h('section', { class: 'aw-sec' },
      h('div', { class: 'aw-sec-head' }, h('p', { class: 'aw-k', text: '03' }), h('h2', { text: 'Rules for the in-chat card' }), h('p', { class: 'muted', text: 'From the Claude and OpenAI app design guidelines, applied to brand assets.' })),
      h('div', { class: 'aw-rules' }, RULES.map(([t, d], i) => h('div', { class: 'aw-rule' }, h('span', { class: 'aw-rule-n', text: String(i + 1).padStart(2, '0') }), h('strong', { text: t }), h('p', { class: 'muted', text: d }))))),
    h('section', { class: 'aw-sec' },
      h('div', { class: 'aw-sec-head' }, h('p', { class: 'aw-k', text: '04' }), h('h2', { text: 'What the server needs' }), h('p', { class: 'muted', text: 'The card and the tools behind it are built and work in Claude Desktop. Two more make it chat-first.' })),
      h('div', { class: 'table-wrap' }, h('table', { class: 'aw-table' },
        h('thead', {}, h('tr', {}, h('th', { text: 'Tool' }), h('th', { text: 'What it does' }), h('th', { text: 'What shows in the chat' }), h('th', { text: '' }))),
        h('tbody', {}, TOOLS.map(([name, what, ui, when]) => h('tr', {}, h('td', { class: 'mono', text: name }), h('td', { text: what }), h('td', { class: 'muted', text: ui }),
          h('td', {}, h('span', { class: `chip ${when === 'today' ? 'is-ok' : ''}` }, h('span', { class: 'dot' }), when === 'today' ? 'Built' : 'New'))))))),
      h('pre', { class: 'aw-code' }, h('code', { text: `// server/card.js: one card for both hosts (MCP Apps, which Claude and ChatGPT support)
registerAppResource(server, 'Brand Brain asset card', 'ui://brand-brain/asset-card', {
  _meta: { ui: { csp: { resourceDomains: ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'] } } },
}, readCard);                                    // one HTML page, the MCP Apps library inlined
server.registerTool('generate_deck', {
  _meta: { ui: { resourceUri: 'ui://brand-brain/asset-card' } },
}, handler);                                     // its result carries { asset } for the card
server.registerTool('save_asset_edits', {
  _meta: { ui: { visibility: ['app'] } },       // the card can call it; the model can't see it
}, saveEdits);
// The card talks to the host over postMessage (JSON-RPC): it reads the tool
// result, asks for fullscreen on Open, downloads the PDF, and reports edits
// with ui/update-model-context so the next request starts from the edited copy.` }))),
    h('section', { class: 'aw-sec aw-try' },
      h('div', {}, h('h2', { text: 'Try the third door' }), h('p', { class: 'muted', text: 'Create on this site runs the same flow with a rule-based stand-in for the model.' })),
      h('a', { class: 'btn is-primary', href: '#create' }, icon('sparkles', { size: 14 }), h('span', { text: 'Open Create' })))));

  return { main, side: [], cleanup: () => cleanups.forEach((fn) => fn()) };
}
