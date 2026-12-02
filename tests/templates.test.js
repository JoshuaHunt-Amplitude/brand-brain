/**
 * Template contract tests: run for EVERY template folder, so a new template
 * gets checked automatically. Run: npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadBrand, loadTemplates } from '../server/load.js';
import { evaluate } from '../server/generate.js';
import { p } from '../server/paths.js';

const brand = await loadBrand();
const templates = await loadTemplates();
const manifest = JSON.parse(await readFile(p('templates/index.json'), 'utf8'));

test('templates/index.json lists every template folder (run `npm run build` if not)', () => {
  assert.deepEqual(manifest.templates.map((t) => t.id).sort(), templates.map((t) => t.id).sort());
});

for (const template of templates) {
  const { id, schema } = template;

  test(`${id}: styles use tokens only (no hex, rgb, named colors or font names)`, () => {
    const css = template.css.replace(/\/\*[\s\S]*?\*\//g, '');
    const problems = [];
    css.split('\n').forEach((line, n) => {
      if (/#[0-9a-f]{3,8}\b/i.test(line)) problems.push(`line ${n + 1}: hex color`);
      if (/\b(rgb|rgba|hsl|hsla|oklch)\(/i.test(line)) problems.push(`line ${n + 1}: color function`);
      if (/:\s*(white|black|red|blue|green|gray|grey|orange|yellow)\b/i.test(line)) problems.push(`line ${n + 1}: named color`);
      if (/font-family\s*:(?!\s*var\()/i.test(line)) problems.push(`line ${n + 1}: font-family without a token`);
      if (/font-size\s*:\s*[\d.]+(px|pt|rem|em)/i.test(line)) problems.push(`line ${n + 1}: font-size without a token`);
    });
    assert.deepEqual(problems, [], `templates/${id}/styles.css must use var(--token) values`);
  });

  test(`${id}: every data-slot in the markup exists in schema.json`, () => {
    const check = (html, slots, where) => {
      const markup = html.replace(/<!--[\s\S]*?-->/g, '');
      for (const [, path] of markup.matchAll(/data-slot(?:-image)?="([^"]+)"/g)) {
        const root = path.split('.')[0];
        assert.ok(root in slots, `${where}: data-slot "${path}" has no "${root}" slot in schema.json`);
      }
    };
    if (schema.kind === 'deck') {
      for (const [layout, html] of Object.entries(template.layouts)) check(html, schema.layouts[layout].slots, `layouts/${layout}.html`);
    } else {
      check(template.html, schema.slots, 'template.html');
    }
  });

  for (const [name, example] of Object.entries(template.examples)) {
    test(`${id}/${name}: ${example.description}`, async () => {
      const result = await evaluate(template, example.input, brand);
      const errors = result.issues.filter((i) => i.level === 'error').map((i) => `${i.path}: ${i.message}`);
      if (example.expect?.valid === false) {
        assert.ok(errors.length > 0, 'expected this example to be rejected');
      } else {
        assert.deepEqual(errors, [], 'expected this example to validate');
      }
      if (example.expect?.gates) {
        assert.deepEqual(result.gate.triggered.map((g) => g.id).sort(), [...example.expect.gates].sort());
      }
    });
  }
}
