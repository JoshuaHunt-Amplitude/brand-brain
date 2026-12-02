/**
 * Turns pipeline results into the text the chat AI reads back.
 * Written so the AI can relay it to the user in plain language and offer fixes.
 */
import { summarizeCheck } from '../core/checker.js';

const bullet = (i) => `- ${i.level} · ${i.path}: ${i.message}${i.fix ? ` Fix: ${i.fix}` : ''}`;

export function formatValidationFailure(out) {
  const errors = out.issues.filter((i) => i.level === 'error');
  const others = out.issues.filter((i) => i.level !== 'error');
  return [
    `NOT GENERATED: ${errors.length} slot${errors.length === 1 ? '' : 's'} need${errors.length === 1 ? 's' : ''} rewriting. The layout is fixed, so the copy has to fit it.`,
    '',
    ...errors.map(bullet),
    ...(others.length ? ['', 'Also worth fixing while you\'re there:', ...others.map(bullet)] : []),
    '',
    `Rewrite only the slots above (summarize to the limit; keep the main idea), then call ${out.template.tool.name} again with the full input. Don't tell the user it failed. Just fix and retry.`,
    ...(out.notes?.length ? ['', ...out.notes] : []),
  ].join('\n');
}

export function formatResult(out) {
  const s = out.template;
  const lines = [];
  const status = out.gate.blockExport ? 'GENERATED AS DRAFT (export blocked pending brand review)'
    : out.gate.draft ? 'GENERATED AS DRAFT (needs brand review before sharing)'
      : out.fit && !out.fit.ok ? 'GENERATED, BUT TEXT OVERFLOWS (fix before sharing)'
        : 'READY';
  lines.push(`${s.name}: ${out.label}. ${status}`);
  if (out.slideCount) lines.push(`${out.slideCount} slides.`);
  lines.push('');
  lines.push(`Open, edit and present: ${out.previewUrl}`);
  if (out.files.pdf) lines.push(`PDF: ${out.files.pdf}`);
  else if (out.pdfSkipped) lines.push(`PDF: not exported (${out.pdfSkipped}).`);
  lines.push(`HTML file: ${out.files.html}`);
  lines.push('');

  lines.push(summarizeCheck(out.check));
  if (out.fit) {
    if (out.fit.ok) {
      const adjusted = out.fit.adjusted.map((a) => a.slot).join(', ');
      lines.push(`Layout: everything fits.${adjusted ? ` Auto-sized to fit: ${adjusted}.` : ''}`);
    } else {
      lines.push('Layout: TEXT OVERFLOWS. No PDF was made, because the layout would be cut off:');
      for (const o of out.fit.overflowing) lines.push(`- ${o.region}: ${o.reason}${o.slots?.length ? ` (slots: ${o.slots.join(', ')})` : ''}`);
      lines.push(`Shorten those slots by about 15–20% and call ${s.tool.name} again.`);
    }
  } else if (out.exportError) {
    lines.push(`Layout check and PDF skipped: ${out.exportError}`);
  }

  for (const g of out.gate.triggered) {
    lines.push(`Review gate: ${g.label} (matched "${g.keyword}" in ${g.path}). ${g.message}`);
  }
  for (const note of out.notes ?? []) lines.push(note);

  const toFix = out.check.issues.filter((i) => i.level !== 'tip');
  const tips = out.check.issues.filter((i) => i.level === 'tip');
  if (toFix.length) lines.push('', 'Issues (offer to fix these for the user):', ...toFix.map(bullet));
  if (tips.length) lines.push('', 'Coaching tips:', ...tips.map(bullet));

  lines.push('', 'Tell the user: open the link to review it. They can click Edit to change any text or drop in their own image (the layout stays locked), use Brand check to see these notes, and Export PDF when it\'s ready.' +
    (s.kind === 'deck' ? ' Arrow keys move between slides; N shows speaker notes, O shows all slides, F presents full screen.' : ''));
  return lines.join('\n');
}
