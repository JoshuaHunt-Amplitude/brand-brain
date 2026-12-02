#!/usr/bin/env node
/**
 * Generate assets from the sample content, without a chat client.
 *
 *   npm run demo                      typical one-pager + typical deck
 *   npm run demo -- one-pager long    one template + example
 *   npm run demo -- all               every example of every template
 *
 * Files land in output/. Open the .html to edit, or the .pdf.
 */
import { generate } from '../server/generate.js';
import { loadTemplates } from '../server/load.js';
import { summarizeCheck } from '../core/checker.js';

const [templateArg, exampleArg] = process.argv.slice(2);
const templates = (await loadTemplates()).filter((t) => t.schema.status === 'available');

const jobs = [];
for (const t of templates) {
  if (templateArg && templateArg !== 'all' && templateArg !== t.id) continue;
  for (const [name, example] of Object.entries(t.examples)) {
    if (exampleArg ? name !== exampleArg : templateArg !== 'all' && name !== 'typical') continue;
    jobs.push({ t, name, example });
  }
}
if (!jobs.length) {
  console.error('Nothing to generate. Try: npm run demo -- one-pager typical');
  process.exit(1);
}

for (const { t, name, example } of jobs) {
  const started = Date.now();
  const out = await generate(t.id, example.input, { screenshot: false });
  const head = `${t.id}/${name}`.padEnd(22);
  if (!out.ok) {
    console.log(`${head} rejected (${out.issues.filter((i) => i.level === 'error').length} errors), as ${example.expect?.valid === false ? 'expected' : 'NOT expected'}`);
    continue;
  }
  const fit = out.fit ? (out.fit.ok ? 'fits' : `OVERFLOW: ${out.fit.overflowing.map((o) => o.region).join(', ')}`) : `fit unknown (${out.exportError})`;
  const gates = out.gate.triggered.map((g) => g.id).join(', ') || 'none';
  console.log(`${head} ${summarizeCheck(out.check)} | ${fit} | gates: ${gates} | ${((Date.now() - started) / 1000).toFixed(1)}s`);
  console.log(`${' '.repeat(22)} ${out.previewUrl}`);
  if (out.files.pdf) console.log(`${' '.repeat(22)} ${out.files.pdf}`);
}
