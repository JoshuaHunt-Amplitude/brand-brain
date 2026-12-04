/**
 * Talks to the real MCP server over stdio, the way Claude Desktop or Cursor
 * would. Rendering/PDF is covered by `npm run test:visual`. Run: npm test
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { p } from '../server/paths.js';

const client = new Client({ name: 'brand-brain-test', version: '0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [p('server/index.js')] }));
after(() => client.close());

const textOf = (result) => result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');

test('exposes the read-only tools and one generate tool per template', async () => {
  const names = (await client.listTools()).tools.map((t) => t.name);
  for (const expected of ['list_available_templates', 'get_brand_guidelines', 'get_messaging', 'get_copy_brief', 'generate_one_pager', 'generate_deck', 'check_copy', 'request_brand_review']) {
    assert.ok(names.includes(expected), `missing tool ${expected}`);
  }
  assert.match(client.getInstructions(), /do not improvise/i);
});

test('unsupported asset types are routed to the brand team', async () => {
  const result = await client.callTool({ name: 'get_copy_brief', arguments: { template: 'billboard' } });
  assert.match(textOf(result), /#brand-help/);
});

test('copy brief bundles slot rules, writing rules and messaging', async () => {
  const brief = textOf(await client.callTool({ name: 'get_copy_brief', arguments: { template: 'one-pager', product: 'experiment', persona: 'marketer' } }));
  assert.match(brief, /### `headline`/);
  assert.match(brief, /Never use/);
  assert.match(brief, /Amplitude Experiment/);
  assert.match(brief, /Growth or lifecycle marketer/);
});

test('check_copy flags off-brand copy without rendering', async () => {
  const result = await client.callTool({ name: 'check_copy', arguments: { template: 'one-pager', slots: { headline: 'A Revolutionary, Best-In-Class Platform!' } } });
  const out = textOf(result);
  assert.match(out, /needs work/);
  assert.match(out, /revolutionary/i);
});

test('generate rejects copy that breaks the limits, with fixable errors', async () => {
  const result = await client.callTool({ name: 'generate_one_pager', arguments: { purpose: 'test', slots: { target_name: 'Acme', headline: 'x '.repeat(60) } } });
  assert.equal(result.isError, true);
  assert.match(textOf(result), /NOT GENERATED/);
  assert.match(textOf(result), /headline is too long/);
});

test('generate tools show the in-chat card; the card’s own tools are hidden from the model', async () => {
  const tools = (await client.listTools()).tools;
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
  for (const name of ['generate_one_pager', 'generate_deck']) {
    assert.equal(byName[name]._meta?.ui?.resourceUri, 'ui://brand-brain/asset-card', `${name} should link to the card`);
  }
  for (const name of ['view_asset', 'save_asset_edits', 'export_asset']) {
    assert.deepEqual(byName[name]?._meta?.ui?.visibility, ['app'], `${name} should be callable by the card only`);
  }
});

test('the card is one self-contained MCP App page', async () => {
  const { contents: [card] } = await client.readResource({ uri: 'ui://brand-brain/asset-card' });
  assert.equal(card.mimeType, 'text/html;profile=mcp-app');
  assert.match(card.text, /window\.McpApps=\{/, 'the MCP Apps library is inlined as a global');
  assert.doesNotMatch(card.text, /<script[^>]+src=/, 'no external scripts: the chat app’s sandbox would block them');
  assert.deepEqual(card._meta.ui.csp.resourceDomains, ['https://fonts.googleapis.com', 'https://fonts.gstatic.com']);
});

test('card tools only open assets in output/', async () => {
  const result = await client.callTool({ name: 'view_asset', arguments: { id: '../package' } });
  assert.equal(result.isError, true);
  assert.match(textOf(result), /isn’t valid/);
});
