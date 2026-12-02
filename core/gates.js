/**
 * Review gates ("speed bumps"). Some content always needs a human from the
 * brand team: events, launches, pricing and legal claims. Gates are defined
 * in config/brand-brain.config.json → reviewGates.gates.
 *
 * When a gate fires, the output gets a DRAFT watermark, and if the gate says
 * blockExport, PDF export is refused (in the server, in the hub, and in the
 * browser's own print dialog).
 *
 * Runs in Node and the browser.
 */
import { collectText } from './text.js';

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * @param {object} gatesConfig   config.reviewGates
 * @param {object} p
 * @param {string} p.purpose     what the asset is for, in the requester's words
 * @param {object[]} p.texts     [{ path, slot, text }] from collectText (slides included)
 * @param {string} p.channel     brand help channel, for messages
 * @returns {{ triggered: object[], draft: boolean, blockExport: boolean }}
 */
export function evaluateGates(gatesConfig, { purpose = '', texts = [], channel = '#brand-help' }) {
  const triggered = [];
  const all = [{ path: 'purpose', slot: 'purpose', text: purpose }, ...texts];

  for (const gate of gatesConfig?.gates ?? []) {
    const fields = gate.fields ?? ['all'];
    const pool = fields.includes('all') ? all : all.filter((t) => fields.includes(t.slot));
    let hit = null;
    for (const keyword of gate.keywords ?? []) {
      const re = new RegExp(`(^|[^\\w])${escapeRegex(keyword)}($|[^\\w])`, 'i');
      const found = pool.find((t) => re.test(t.text));
      if (found) { hit = { keyword, path: found.path }; break; }
    }
    if (hit) {
      triggered.push({
        id: gate.id,
        label: gate.label,
        keyword: hit.keyword,
        path: hit.path,
        watermark: !!gate.watermark,
        blockExport: !!gate.blockExport,
        message: String(gate.message ?? '').replaceAll('{channel}', channel),
      });
    }
  }
  return {
    triggered,
    draft: triggered.some((g) => g.watermark),
    blockExport: triggered.some((g) => g.blockExport),
  };
}

/** Gather every gate-checkable string from a document's slots. */
export function documentTexts(slots) {
  return collectText(slots);
}

/** Gather text from a deck. Slide slots keep their slot names, so field-scoped gates work. */
export function deckTexts(deck, slides) {
  return [
    ...collectText(deck ?? {}, 'deck.'),
    ...slides.flatMap((s, i) => [
      ...collectText(s.slots, `slides[${i}].`),
      ...(s.notes ? [{ path: `slides[${i}].notes`, slot: 'notes', text: s.notes }] : []),
    ]),
  ];
}
