/**
 * Unit tests for the shared engine. Run: npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fill } from '../core/template-engine.js';
import { flattenTokens, tokensToCss } from '../core/tokens.js';
import { validateSlots, validateDeck, hasErrors } from '../core/validate.js';
import { checkDocument } from '../core/checker.js';
import { evaluateGates, documentTexts } from '../core/gates.js';
import { lookupMessaging } from '../core/messaging.js';
import { renderDocument } from '../core/render.js';
import { loadBrand, loadTemplate, renderEnv } from '../server/load.js';

const brand = await loadBrand();

test('template engine escapes slot text and supports sections, lists and partials', () => {
  const out = fill('<h1>{{title}}</h1>{{#items}}<i>{{@number}}:{{.}}</i>{{/items}}{{^quote}}none{{/quote}}{{> foot}}', {
    title: '<script>alert(1)</script>', items: ['a', 'b'], foot: 'x',
  }, 'test', { foot: '<b>{{title}}</b>' });
  assert.ok(!out.includes('<script>'), 'slot HTML must be escaped');
  assert.ok(out.includes('&lt;script&gt;'));
  assert.ok(out.includes('<i>1:a</i><i>2:b</i>'));
  assert.ok(out.includes('none'));
});

test('raw HTML is only allowed for brand-owned values', () => {
  assert.equal(fill('{{{brand.logo}}}', { brand: { logo: '<svg/>' } }), '<svg/>');
  assert.throws(() => fill('{{{headline}}}', { headline: '<b>' }), /not allowed/);
});

test('tokens: references become CSS variables', () => {
  const tree = { color: { a: { $value: '#000', $type: 'color' }, b: { $value: '{color.a}', $type: 'color' } } };
  assert.deepEqual(flattenTokens(tree).map((t) => t.name), ['color-a', 'color-b']);
  assert.ok(tokensToCss(tree).includes('--color-b: var(--color-a);'));
});

const opSchema = (await loadTemplate('one-pager')).schema;

test('validation: required, too long, truncate, locked, too many items', () => {
  const { slots, issues } = validateSlots(opSchema.slots, {
    target_name: 'Acme',
    eyebrow: 'An eyebrow that is far too long for its little slot at the top',
    headline: 'x'.repeat(90),
    challenge_label: 'Changed!',
    solution_points: [1, 2, 3, 4].map(() => ({ title: 'Point', body: 'A body that is long enough to pass the minimum.' })),
  });
  const codes = issues.map((i) => `${i.path}:${i.code}`);
  assert.ok(codes.includes('headline:too-long'));
  assert.ok(codes.includes('subhead:required'));
  assert.ok(codes.includes('eyebrow:truncated'));
  assert.ok(codes.includes('challenge_label:locked'));
  assert.ok(codes.includes('solution_points:too-many'));
  assert.equal(slots.challenge_label, 'The challenge', 'locked copy always wins');
  assert.ok(slots.eyebrow.endsWith('…') && slots.eyebrow.length <= 44);
});

test('validation: unknown images and layouts are rejected', () => {
  const ctx = { imageOptions: [{ id: 'funnel-chart' }] };
  const { issues } = validateSlots({ img: { type: 'image', options: 'approved-images' } }, { img: 'stock-photo-42' }, ctx);
  assert.equal(issues[0].code, 'unknown-image');
  const deck = validateDeck({ layouts: { title: { slots: {} } }, deckSlots: {} }, { slides: [{ layout: 'mega-collage', slots: {} }] }, ctx);
  assert.ok(hasErrors(deck.issues));
  assert.equal(deck.issues[0].code, 'unknown-layout');
});

test('checker: banned phrases, title case, invented numbers and density', () => {
  const slots = {
    target_name: 'Northwind Bank',
    headline: 'Unlock The Power Of Best-In-Class Analytics Today',
    stats: [{ value: '97%', label: 'made up' }],
    challenge: 'word '.repeat(400),
  };
  const result = checkDocument({ schema: opSchema, slots, rules: brand.rules, messaging: brand.messaging, config: brand.config });
  const codes = result.issues.map((i) => i.code);
  assert.ok(codes.includes('banned-phrase'));
  assert.ok(codes.includes('title-case'));
  assert.ok(codes.includes('unverified-claim'));
  assert.ok(codes.includes('too-dense'));
  assert.ok(result.score < 80 && !result.pass);
});

test('gates: "event" alone never fires; conference does and blocks export', () => {
  const gates = brand.config.reviewGates;
  const quiet = evaluateGates(gates, { purpose: 'follow-up', texts: documentTexts({ challenge: 'Track every product event in real time.' }) });
  assert.equal(quiet.triggered.length, 0);
  const loud = evaluateGates(gates, { purpose: 'Handout for our conference booth', texts: [] });
  assert.ok(loud.blockExport && loud.draft);
  assert.equal(loud.triggered[0].id, 'events');
});

test('gates: launch words only count in purpose and headlines', () => {
  const gates = brand.config.reviewGates;
  const body = evaluateGates(gates, { purpose: 'follow-up', texts: documentTexts({ challenge: 'Teams launch experiments every week.' }) });
  assert.equal(body.triggered.length, 0);
  const headline = evaluateGates(gates, { purpose: 'follow-up', texts: documentTexts({ headline: 'Introducing agents for every team' }) });
  assert.equal(headline.triggered[0]?.id, 'launches');
  assert.equal(headline.blockExport, false);
});

test('messaging lookup is forgiving', () => {
  const r = lookupMessaging(brand.messaging, { product: 'Session Replay', persona: 'PMs', industry: 'banking' });
  assert.equal(r.product.id, 'session-replay');
  assert.equal(r.persona.id, 'product-manager');
  assert.equal(r.industry.id, 'financial-services');
  assert.deepEqual(lookupMessaging(brand.messaging, { persona: 'astronaut' }).unmatched, ['persona "astronaut"']);
});

test('render: AI text can never inject markup into the page', async () => {
  const template = await loadTemplate('one-pager');
  const input = structuredClone(template.examples.typical.input.slots);
  input.headline = '<img src=x onerror=alert(1)> headline';
  const { slots } = validateSlots(template.schema.slots, input, { imageOptions: brand.images });
  const html = renderDocument({ template, slots, meta: { mode: 'export', channel: '#x' }, env: renderEnv(brand) });
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt; headline'));
});
