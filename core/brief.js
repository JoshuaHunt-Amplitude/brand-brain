/**
 * Copy brief: everything the chat AI needs to write on-brand copy for one
 * template, in one readable package.
 *
 * Instead of one big "write me a one-pager" prompt, the brief gives the AI a
 * separate, tightly-scoped instruction for every slot (from the template's
 * prompts/ folder), the exact limits, the writing rules, and the approved
 * messaging for this product / persona / industry. The AI writes slot by slot,
 * then the server validates and checks every slot.
 *
 * The hub also uses this: "Copy AI brief" lets someone paste it into any chat
 * tool, even one without MCP.
 *
 * Runs in Node and the browser.
 */

function limits(def) {
  const parts = [];
  if (def.type === 'locked') return `locked: "${def.value}" (don't write this)`;
  parts.push(def.required ? 'required' : 'optional');
  if (def.type === 'image') {
    parts.push(def.options === 'approved-images' ? 'approved image id' : 'image');
    if (def.allowVideo) parts.push('users can drop in video later');
  }
  if (def.type === 'choice') parts.push(`one of: ${def.options.join(' | ')} (default ${def.default})`);
  if (def.type === 'list') parts.push(`${def.minItems ?? 0}–${def.maxItems} items`);
  if (def.minChars) parts.push(`min ${def.minChars} chars`);
  if (def.maxChars) parts.push(`max ${def.maxChars} chars`);
  if (def.maxWords) parts.push(`max ${def.maxWords} words`);
  if (def.case === 'sentence') parts.push('sentence case');
  if (def.claim || def.claims) parts.push('approved proof points only');
  if (def.default) parts.push(`default "${def.default}"`);
  return parts.join(' · ');
}

function slotLines(slots, indent = '') {
  const out = [];
  for (const [name, def] of Object.entries(slots)) {
    out.push(`${indent}- \`${name}\` (${def.label ?? name}): ${limits(def)}${def.help ? `. ${def.help}` : ''}`);
    if (def.type === 'group') out.push(...slotLines(def.fields, `${indent}  `));
    if (def.type === 'list' && !def.item?.type) out.push(...slotLines(def.item, `${indent}  `));
    if (def.type === 'list' && def.item?.type) out.push(`${indent}  - each item: ${limits(def.item)}`);
  }
  return out;
}

function messagingSection(found) {
  if (!found) return [];
  const lines = ['## Approved messaging for this request', ''];
  if (found.meta?.status) lines.push(`> ${found.meta.status}`, `> Last updated: ${found.meta.lastUpdated} · Source: ${found.meta.source}`, '');
  lines.push(`**${found.company.name}:** ${found.company.oneLiner}`, '');
  if (found.product) {
    lines.push(`### Product: ${found.product.name}`, found.product.oneLiner, '');
    for (const v of found.product.valueProps ?? []) lines.push(`- **${v.title}:** ${v.body}`);
    lines.push('');
  }
  if (found.persona) {
    const p = found.persona;
    lines.push(`### Persona: ${p.name}`, `Angle: ${p.angle}`, `Cares about: ${p.cares.join('; ')}`, `Pains: ${p.pains.join('; ')}`, `Words to use: ${p.use.join(', ')} · Avoid: ${p.avoid.join(', ')}`, '');
  }
  if (found.industry) {
    const i = found.industry;
    lines.push(`### Industry: ${i.name}`, i.context, `Hooks: ${i.hooks.join('; ')}`);
    if (i.watchouts?.length) lines.push(`Watch out: ${i.watchouts.join('; ')}`);
    lines.push('');
  }
  if (found.unmatched?.length) {
    lines.push(`No approved messaging found for ${found.unmatched.join(', ')}. Available: products ${found.available.products.join(', ')}; personas ${found.available.personas.join(', ')}; industries ${found.available.industries.join(', ')}.`, '');
  }
  return lines;
}

/**
 * @param {object} p
 * @param {object} p.template     { id, schema, prompts: { [name]: text } }
 * @param {object} p.messaging    result of lookupMessaging (or null)
 * @param {object[]} p.proofPoints  allProofPoints(messaging)
 * @param {object} p.rules        writing-rules.json
 * @param {string} p.voice        voice-and-tone.md text
 * @param {object[]} p.images     approved images [{ id, alt, useFor }]
 * @param {object} p.config       brand-brain.config.json
 * @param {object} [p.example]    an example input to show the shape
 * @param {string} [p.target]     the company it's for
 */
export function buildCopyBrief({ template, messaging, proofPoints = [], rules, voice, images = [], config, example, target }) {
  const { schema, prompts = {} } = template;
  const lines = [];
  lines.push(`# Copy brief: ${schema.name}${target ? ` for ${target}` : ''}`, '');
  lines.push(schema.summary, '', `**Use for:** ${schema.useWhen}`, `**Not for:** ${schema.notFor} If the request is one of these, stop and point the user to ${config.brandHelpChannel}.`, '');

  lines.push('## How this works', '');
  lines.push('- The layout, logos, colors and graphics are locked by the brand team. You only write the text slots below and choose from approved images.');
  lines.push('- Write ONE slot at a time, following that slot\'s instructions, and check its limit before moving on.');
  lines.push(`- Then call \`${schema.tool.name}\`. If it returns errors, rewrite exactly the slots it names (summarize to the limit) and call it again.`);
  lines.push('- Pass `purpose`: one line on what the asset is for. Review gates read it.', '');

  if (prompts._overview) lines.push('## Approach', '', prompts._overview.trim(), '');

  if (schema.kind === 'deck') {
    lines.push('## Deck-level slots', '', ...slotLines(schema.deckSlots ?? {}), '');
    lines.push('## Slide layout library (pick only from these)', '');
    for (const [id, layout] of Object.entries(schema.layouts)) {
      lines.push(`### \`${id}\`: ${layout.name}`, `Use when: ${layout.useWhen} Density: ideally ${layout.density?.idealWords?.join('–') ?? '?'} words, max ${layout.density?.maxWords ?? '?'}.`, ...slotLines(layout.slots), '');
    }
    if (prompts.layouts) lines.push('## Writing each layout', '', prompts.layouts.trim(), '');
    lines.push('Every slide can also have `notes` (speaker notes, max ' + (schema.deckRules?.maxNotesChars ?? 1500) + ' chars). Put detail there, not on the slide.', '');
  } else {
    lines.push('## Slots (write each one separately)', '');
    for (const [name, def] of Object.entries(schema.slots)) {
      if (def.type === 'locked') continue;
      lines.push(`### \`${name}\`: ${limits(def)}`);
      if (def.type === 'group' || def.type === 'list') lines.push(...slotLines(def.type === 'group' ? def.fields : (def.item?.type ? { item: def.item } : def.item)));
      lines.push(prompts[name]?.trim() || def.help || '', '');
    }
    const locked = Object.entries(schema.slots).filter(([, d]) => d.type === 'locked');
    if (locked.length) lines.push(`Locked copy (don't write): ${locked.map(([n, d]) => `${n} = "${d.value}"`).join('; ')}.`, '');
    if (schema.density) lines.push(`**Density:** aim for ${schema.density.idealWords.join('–')} words on the page in total (max ${schema.density.maxWords}).`, '');
  }

  lines.push('## Writing rules', '', voice.trim(), '');
  lines.push(`**Never use:** ${rules.bannedPhrases.map((b) => `"${b.phrase}"`).join(', ')}.`);
  lines.push(`**Also checked:** ${rules.styleRules.map((r) => r.message).join(' ')}`, '');

  lines.push(...messagingSection(messaging));

  if (proofPoints.length) {
    lines.push('## Approved proof points (the ONLY numbers you may use)', '');
    for (const p of proofPoints) lines.push(`- \`${p.value}\` ${p.label} (${p.product})${p.sample ? ' [SAMPLE, prototype only]' : ''}`);
    lines.push('');
  }

  if (images.length) {
    lines.push('## Approved images (use the id)', '');
    for (const img of images) lines.push(`- \`${img.id}\`: ${img.useFor}`);
    lines.push('');
  }

  if (schema.layoutRules?.length) {
    lines.push('## What the layout does with long or short content', '', ...schema.layoutRules.map((r) => `- ${r}`), '');
  }

  const gates = config.reviewGates?.gates ?? [];
  if (gates.length) {
    lines.push('## Review gates', '', 'These put the asset into brand review (DRAFT watermark; some block export). Tell the user up front if their request will trigger one:', '');
    for (const g of gates) lines.push(`- **${g.label}**${g.blockExport ? ' (export blocked)' : ''}: ${g.keywords.slice(0, 8).join(', ')}…`);
    lines.push('');
  }

  if (example) {
    lines.push(`## Example call shape for \`${schema.tool.name}\``, '', '```json', JSON.stringify(example, null, 2), '```', '');
  }
  return lines.join('\n');
}
