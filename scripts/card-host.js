#!/usr/bin/env node
/**
 * Card preview: `npm run card`, then open http://localhost:4401
 *
 * Plays the part of Claude or ChatGPT so you can try the in-chat card without
 * restarting your chat app. It starts the Brand Brain MCP server the same way
 * a chat app does, runs a generate_* tool with a template's example input,
 * and shows the card in a sandboxed frame, answering its requests (tools,
 * full screen, downloads, model context) the way an MCP Apps host does.
 *
 * It's a stand-in: the real test is in the chat app. See docs/connect.md.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { p } from '../server/paths.js';
import { loadTemplates } from '../server/load.js';

const PORT = Number(process.env.PORT ?? 4401);

const client = new Client({ name: 'brand-brain-card-preview', version: '1.0.0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [p('server/index.js')], stderr: 'inherit' }));

// Example requests: each available template's typical example, plus any gated one.
const PROMPTS = {
  typical: (name) => `Make a ${name.toLowerCase()} for Northwind Bank's product team.`,
  gated: (name) => `Make a ${name.toLowerCase()} to hand out at our conference booth.`,
};
const examples = [];
for (const t of (await loadTemplates()).filter((x) => x.schema.status === 'available')) {
  for (const kind of ['typical', 'gated']) {
    const ex = t.examples[kind];
    if (ex?.input) examples.push({ id: `${t.id}-${kind}`, label: `${t.schema.name}${kind === 'gated' ? ' (needs review)' : ''}`, tool: t.schema.tool.name, prompt: PROMPTS[kind](t.schema.name), args: ex.input });
  }
}

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};
async function body(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(await readFile(p('scripts/card-host.html')));
    }
    if (req.method === 'GET' && url.pathname === '/api/examples') return json(res, 200, examples);
    if (req.method === 'GET' && url.pathname === '/api/tools') return json(res, 200, (await client.listTools()).tools);
    if (req.method === 'GET' && url.pathname === '/api/resource') {
      const out = await client.readResource({ uri: url.searchParams.get('uri') });
      return json(res, 200, out.contents[0]);
    }
    if (req.method === 'POST' && url.pathname === '/api/call') {
      const { name, arguments: args } = await body(req);
      const tools = (await client.listTools()).tools;
      const tool = tools.find((t) => t.name === name);
      if (!tool) return json(res, 404, { error: `No tool called ${name}.` });
      return json(res, 200, { tool, result: await client.callTool({ name, arguments: args }) });
    }
    json(res, 404, { error: 'Not found' });
  } catch (error) {
    json(res, 500, { error: error.message });
  }
}).listen(PORT, () => {
  console.log(`Brand Brain card preview: http://localhost:${PORT}`);
});
