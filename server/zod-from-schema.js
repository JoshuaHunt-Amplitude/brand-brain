/**
 * Builds each generate_* tool's input schema from the template's schema.json,
 * so the chat AI sees every slot, with its limits, in the tool definition.
 *
 * Types only, deliberately loose: limits are described here but enforced by
 * core/validate.js, which returns friendlier, fixable errors than a schema
 * rejection would.
 */
import { z } from 'zod';

function describe(def) {
  const bits = [def.label];
  if (def.required) bits.push('required');
  if (def.minChars) bits.push(`min ${def.minChars} chars`);
  if (def.maxChars) bits.push(`max ${def.maxChars} chars`);
  if (def.maxWords) bits.push(`max ${def.maxWords} words`);
  if (def.minItems || def.maxItems) bits.push(`${def.minItems ?? 0}–${def.maxItems} items`);
  if (def.case === 'sentence') bits.push('sentence case');
  if (def.claim || def.claims) bits.push('approved proof points only');
  if (def.options === 'approved-images') bits.push('an approved image id from get_copy_brief');
  if (def.help) bits.push(def.help);
  return bits.filter(Boolean).join('. ');
}

function slotToZod(def) {
  let schema;
  switch (def.type) {
    case 'text': schema = z.string(); break;
    case 'choice': schema = z.enum(def.options); break;
    case 'image': schema = z.union([z.string(), z.object({ src: z.string(), alt: z.string().optional() })]); break;
    case 'group': schema = z.object(fieldsToZod(def.fields)); break;
    case 'list': schema = z.array(def.item?.type ? slotToZod(def.item) : z.object(fieldsToZod(def.item))); break;
    default: return null;
  }
  return schema.optional().describe(describe(def));
}

export function fieldsToZod(slots) {
  const shape = {};
  for (const [name, def] of Object.entries(slots)) {
    const schema = slotToZod(def);
    if (schema) shape[name] = schema;
  }
  return shape;
}

const common = {
  purpose: z.string().describe('One line: what this asset is for and who will see it (e.g. "follow-up after a discovery call"). Review gates read this.'),
  product: z.string().optional().describe('Product focus, e.g. "analytics" (for messaging and logging).'),
  persona: z.string().optional().describe('Audience persona, e.g. "product manager".'),
  industry: z.string().optional().describe('Audience industry, e.g. "financial services".'),
};

/** Input shape for a template's generate tool. */
export function toolInputShape(schema) {
  if (schema.kind === 'deck') {
    const layoutIds = Object.keys(schema.layouts);
    return {
      ...common,
      deck: z.object(fieldsToZod(schema.deckSlots ?? {})).describe('Deck-level settings: title (footer) and theme.'),
      slides: z.array(z.object({
        layout: z.enum(layoutIds).describe('One approved layout. Never invent layouts.'),
        slots: z.record(z.string(), z.any()).describe('Slot values for this layout. See get_copy_brief({ template: "deck" }) for each layout\'s slots and limits.'),
        notes: z.string().optional().describe('Speaker notes: what the presenter says. Put detail here, not on the slide.'),
      })).describe(`Slides in order. Start with "title", end with "closing". Max ${schema.deckRules?.maxSlides ?? 30}.`),
    };
  }
  return {
    ...common,
    target_domain: z.string().optional().describe('The company\'s website domain (e.g. "northwind.com"), used to fetch their logo.'),
    slots: z.object(fieldsToZod(schema.slots)).describe('Slot text. Locked slots are filled automatically.'),
  };
}
