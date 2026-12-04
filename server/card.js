/**
 * The in-chat card: an MCP App (https://modelcontextprotocol.io/extensions/apps).
 *
 * Chat apps that support MCP Apps (Claude, ChatGPT, VS Code…) show it when a
 * generate_* tool runs: the asset, four facts, Open and Export PDF. Open goes
 * full screen for hands-on edits. Apps that don't support it ignore it and
 * show the text result as before.
 *
 * What's here:
 *   CARD_URI / cardToolMeta   link a tool to the card
 *   registerCard(server)      the card resource and three tools only the card
 *                             calls (hidden from the model): view_asset,
 *                             save_asset_edits, export_asset
 *
 * The card's look and behaviour live in server/card/card.css and card.js.
 * The MCP Apps client library is inlined into the page, because the chat
 * app's sandbox doesn't load scripts from elsewhere.
 */
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { z } from 'zod';
import { RESOURCE_MIME_TYPE, registerAppResource } from '@modelcontextprotocol/ext-apps/server';
import { p } from './paths.js';
import { exportAsset, saveEdits, viewAsset } from './assets.js';

export const CARD_URI = 'ui://brand-brain/asset-card';

/** _meta for a tool whose result the card shows. */
export const cardToolMeta = {
  ui: { resourceUri: CARD_URI },
  'ui/resourceUri': CARD_URI, // older hosts read this key
  'openai/toolInvocation/invoking': 'Drafting from approved messaging…',
  'openai/toolInvocation/invoked': 'Draft ready',
};

/** What the card's sandbox may load: the brand fonts. Everything else is inline. */
const CARD_RESOURCE_META = {
  ui: {
    csp: { resourceDomains: ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'] },
    prefersBorder: false, // the card draws its own frame
  },
};

/**
 * The library ships as an ES module ending in `export{a as App,…};`. Inline
 * module scripts can't be imported from, so turn the exports into a global.
 */
function asGlobal(bundle) {
  const match = /export\s*\{([^}]*)\}\s*;?\s*$/.exec(bundle);
  if (!match) throw new Error('The MCP Apps library changed shape: update asGlobal() in server/card.js.');
  const names = match[1].split(',').map((pair) => {
    const [local, exported] = pair.trim().split(/\s+as\s+/);
    return `${JSON.stringify(exported ?? local)}:${local}`;
  });
  return `${bundle.slice(0, match.index)}window.McpApps={${names.join(',')}};`;
}

const noScriptEnd = (js) => js.replace(/<\/script/gi, '<\\/script');

let cached = null;
/** The card page, built once per server start. */
export async function cardHtml() {
  if (cached) return cached;
  const require = createRequire(import.meta.url);
  const [bundle, css, js] = await Promise.all([
    readFile(require.resolve('@modelcontextprotocol/ext-apps/app-with-deps'), 'utf8'),
    readFile(p('server/card/card.css'), 'utf8'),
    readFile(p('server/card/card.js'), 'utf8'),
  ]);
  cached = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Brand Brain</title>
<style>${css}</style>
</head>
<body>
<script>${noScriptEnd(asGlobal(bundle))}</script>
<script>${noScriptEnd(js)}</script>
</body>
</html>`;
  return cached;
}

const result = (structuredContent, text) => ({ content: [{ type: 'text', text }], structuredContent });
const failure = (text) => ({ content: [{ type: 'text', text }], isError: true });
async function safely(fn) {
  try {
    return await fn();
  } catch (error) {
    return failure(error.message);
  }
}
const CARD_ONLY = { ui: { visibility: ['app'] } };
const CARD_ONLY_NOTE = 'Used by the Brand Brain card in the chat. Don’t call it yourself.';

export function registerCard(server) {
  registerAppResource(server, 'Brand Brain asset card', CARD_URI, {
    description: 'Shows a generated asset in the chat, with Open (full-screen editor) and Export PDF.',
    _meta: CARD_RESOURCE_META,
  }, async () => ({
    contents: [{ uri: CARD_URI, mimeType: RESOURCE_MIME_TYPE, text: await cardHtml(), _meta: CARD_RESOURCE_META }],
  }));

  server.registerTool('view_asset', {
    title: 'Show an asset in the card',
    description: `Returns a generated asset as an editable page. ${CARD_ONLY_NOTE}`,
    inputSchema: { id: z.string().describe('Asset id from a generate_* result.') },
    annotations: { readOnlyHint: true },
    _meta: CARD_ONLY,
  }, ({ id }) => safely(async () => {
    const view = await viewAsset(id);
    return result(view, `${view.asset.format} "${view.asset.title}", v${view.asset.version}.`);
  }));

  const edit = z.object({ slide: z.number().int().min(0).optional(), path: z.string(), value: z.string() });
  const image = z.object({ slide: z.number().int().min(0).optional(), path: z.string(), src: z.string(), alt: z.string().optional(), kind: z.string().optional() });
  server.registerTool('save_asset_edits', {
    title: 'Save edits from the card',
    description: `Applies text and image edits made in the card and saves them as a new version. ${CARD_ONLY_NOTE}`,
    inputSchema: { id: z.string(), edits: z.array(edit).optional(), images: z.array(image).optional() },
    _meta: CARD_ONLY,
  }, ({ id, edits, images }) => safely(async () => {
    const saved = await saveEdits(id, edits ?? [], images ?? []);
    if (!saved.ok) return { ...result(saved, `Not saved. ${saved.issues?.map((i) => `${i.path}: ${i.message}`).join(' ') ?? saved.message}`), isError: true };
    return result(saved, saved.unchanged ? 'No changes.' : `Saved as v${saved.asset.version}.`);
  }));

  server.registerTool('export_asset', {
    title: 'Export an asset as PDF',
    description: `Returns an asset's PDF for download. ${CARD_ONLY_NOTE}`,
    inputSchema: { id: z.string() },
    annotations: { readOnlyHint: true },
    _meta: CARD_ONLY,
  }, ({ id }) => safely(async () => {
    const file = await exportAsset(id);
    return result(file, `PDF ready: ${file.name} (${Math.round(file.bytes / 1024)} KB), saved at ${file.path}.`);
  }));
}
