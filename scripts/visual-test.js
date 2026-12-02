#!/usr/bin/env node
/**
 * Visual regression test: renders every example of every template (typical,
 * long, short, ...) in headless Chrome and checks two things:
 *
 *   1. Fit: nothing overflows (the auto-fit runtime's report must be ok).
 *   2. Looks: each page/slide is compared to a saved baseline screenshot.
 *      More than 0.5% of pixels changed = fail, with a diff image to inspect.
 *
 *   npm run test:visual            check against baselines (first run creates them)
 *   npm run test:visual:update     accept the current look as the new baseline
 *
 * Screens: tests/__screenshots__/{baseline,current,diff}/
 * Needs Google Chrome, and network for the web fonts.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { p } from '../server/paths.js';
import { loadBrand, loadTemplates, renderEnv } from '../server/load.js';
import { evaluate } from '../server/generate.js';
import { renderDeck, renderDocument } from '../core/render.js';

const UPDATE = process.argv.includes('--update');
const THRESHOLD = 0.005;
const dirs = { baseline: p('tests/__screenshots__/baseline'), current: p('tests/__screenshots__/current'), diff: p('tests/__screenshots__/diff') };
for (const dir of Object.values(dirs)) await mkdir(dir, { recursive: true });

const brand = await loadBrand();
const env = renderEnv(brand);
const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const NO_MOTION = '*, *::before, *::after { transition: none !important; animation: none !important; }';

let failures = 0;
const report = (ok, label, detail) => {
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✖'} ${label}${detail ? `  ${detail}` : ''}`);
};

async function compare(name, png) {
  const basePath = join(dirs.baseline, `${name}.png`);
  await writeFile(join(dirs.current, `${name}.png`), png);
  if (UPDATE || !existsSync(basePath)) {
    await writeFile(basePath, png);
    return { ok: true, detail: UPDATE ? 'baseline updated' : 'baseline created' };
  }
  const a = PNG.sync.read(await readFile(basePath));
  const b = PNG.sync.read(png);
  if (a.width !== b.width || a.height !== b.height) return { ok: false, detail: `size changed ${a.width}x${a.height} → ${b.width}x${b.height}` };
  const diff = new PNG({ width: a.width, height: a.height });
  const changed = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0.1 });
  const ratio = changed / (a.width * a.height);
  if (ratio > THRESHOLD) await writeFile(join(dirs.diff, `${name}.png`), PNG.sync.write(diff));
  return { ok: ratio <= THRESHOLD, detail: `${(ratio * 100).toFixed(2)}% pixels changed${ratio > THRESHOLD ? ` (see diff/${name}.png)` : ''}` };
}

for (const template of await loadTemplates()) {
  for (const [exampleName, example] of Object.entries(template.examples)) {
    if (example.expect?.valid === false) continue;
    const label = `${template.id}/${exampleName}`;
    const result = await evaluate(template, example.input, brand);
    if (!result.ok) { report(false, label, 'did not validate (run npm test)'); continue; }

    const meta = { mode: 'export', channel: brand.config.brandHelpChannel, gate: result.gate };
    const html = template.schema.kind === 'deck'
      ? renderDeck({ template, deck: result.validated.deck, slides: result.validated.slides, meta, env })
      : renderDocument({ template, slots: result.validated.slots, meta, env });
    const file = join(dirs.current, `${template.id}-${exampleName}.html`);
    await writeFile(file, html);

    await page.goto(pathToFileURL(file).href);
    await page.addStyleTag({ content: NO_MOTION });
    await page.waitForFunction(() => document.documentElement.getAttribute('data-fonts') === 'ready', null, { timeout: 10000 }).catch(() => {});
    const fit = await page.evaluate(() => window.bbFit());
    const expectFit = example.expect?.fit ?? 'ok';
    const fitOk = (fit.ok ? 'ok' : 'overflow') === expectFit;
    report(fitOk, `${label} fit`, fit.ok ? '' : fit.overflowing.map((o) => o.region).join(', '));

    if (template.schema.kind === 'deck') {
      const count = await page.evaluate(() => document.querySelectorAll('.deck-stage .slide').length);
      for (let i = 0; i < count; i++) {
        await page.evaluate((n) => window.bbDeck.go(n, { silent: true }), i);
        const shot = await page.locator('.deck-stage').screenshot();
        const r = await compare(`${template.id}-${exampleName}-${String(i + 1).padStart(2, '0')}`, shot);
        report(r.ok, `${label} slide ${i + 1}`, r.detail);
      }
    } else {
      const shot = await page.locator('.page').first().screenshot();
      const r = await compare(`${template.id}-${exampleName}`, shot);
      report(r.ok, `${label} page`, r.detail);
    }
  }
}

await browser.close();
console.log(failures ? `\n${failures} visual check(s) failed.` : '\nAll visual checks passed.');
process.exit(failures ? 1 : 0);
