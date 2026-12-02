/**
 * The hub's copy of the generation pipeline (validate → check → gates →
 * render), shared by the generator and the gallery. Same core modules as
 * the MCP server, so results match.
 */
import { validateDeck, validateSlots } from '../core/validate.js';
import { checkDeck, checkDocument } from '../core/checker.js';
import { deckTexts, documentTexts, evaluateGates } from '../core/gates.js';
import { renderDeck, renderDocument } from '../core/render.js';

/** "8.5in" → 816, "1080px" → 1080 (CSS pixels, 96 per inch). */
const toPx = (v, fallback) => {
  const m = /^([\d.]+)(px|in)?$/.exec(String(v ?? '').trim());
  return m ? Math.round(Number(m[1]) * (m[2] === 'in' ? 96 : 1)) : fallback;
};

/** A template's page size in CSS pixels. Decks are always 1920 x 1080. */
export function pageSize(schema) {
  if (schema.kind === 'deck') return { W: 1920, H: 1080 };
  return { W: toPx(schema.page?.width, 816), H: toPx(schema.page?.height, 1056) };
}

/** Validate, brand-check and gate one input ({ purpose, slots } or { deck, slides }). */
export function evaluateState(template, state, brand) {
  const { schema } = template;
  const { config } = brand;
  const vctx = { imageOptions: brand.images };
  const common = { rules: brand.rules, messaging: brand.messaging, config };
  let result;
  if (schema.kind === 'deck') {
    const v = validateDeck(schema, { deck: state.deck, slides: state.slides }, vctx);
    result = { deck: v.deck, slides: v.slides, check: checkDeck({ schema, deck: v.deck, slides: v.slides, validationIssues: v.issues, ...common }), texts: deckTexts(v.deck, v.slides) };
  } else {
    const v = validateSlots(schema.slots, state.slots ?? {}, vctx);
    result = { slots: v.slots, check: checkDocument({ schema, slots: v.slots, validationIssues: v.issues, ...common }), texts: documentTexts(v.slots) };
  }
  result.gate = evaluateGates(config.reviewGates, { purpose: state.purpose ?? '', texts: result.texts, channel: config.brandHelpChannel });
  result.errors = result.check.issues.filter((i) => i.level === 'error');
  return result;
}

/** Render an evaluated input to a complete HTML file. */
export function renderState(template, ev, meta, env) {
  return template.schema.kind === 'deck'
    ? renderDeck({ template, deck: ev.deck, slides: ev.slides, meta, env })
    : renderDocument({ template, slots: ev.slots, meta, env });
}
