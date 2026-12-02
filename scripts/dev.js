#!/usr/bin/env node
/**
 * Dev preview server with live reload: `npm run dev`, then open
 * http://localhost:4400 (the brand hub).
 *
 * - Serves this folder as-is: the same files GitHub Pages would serve.
 * - Save tokens.json, a template, a schema or a guideline and every open
 *   page reloads. Token and schema edits rebuild tokens.css and the template
 *   list first.
 * - Generated files in output/ are served too, so MCP previews open at
 *   http://localhost:4400/output/<file>.html.
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { watch } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { ROOT } from '../server/paths.js';
import { build } from './build.js';

const PORT = Number(process.env.PORT ?? 4400);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.pdf': 'application/pdf',
  '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.woff2': 'font/woff2',
};
const RELOAD_SNIPPET = '<script>new EventSource("/__reload").onmessage = () => location.reload();</script>';
const clients = new Set();

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname === '/__health') return res.end('ok');
  if (url.pathname === '/__reload') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
    res.write(': connected\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (url.pathname === '/') {
    res.writeHead(302, { location: '/hub/' });
    return res.end();
  }

  // Resolve safely inside the project folder.
  let file = normalize(join(ROOT, decodeURIComponent(url.pathname)));
  if (file !== ROOT && !file.startsWith(ROOT + sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (file.includes(`${sep}node_modules${sep}`) || file.includes(`${sep}.git${sep}`)) {
    res.writeHead(404);
    return res.end('Not found');
  }
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    let body = await readFile(file);
    const type = TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
    if (type.startsWith('text/html')) body = Buffer.from(body.toString('utf8').replace(/<\/body>/i, `${RELOAD_SNIPPET}</body>`));
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  }
});

// Rebuild generated files when a source changes, then reload every open page.
const SOURCES = /(tokens\.json|schema\.json|images\.json)$/;
let timer;
let needsBuild = false;
function changed(path) {
  if (!path || /(^|\/)\./.test(path)) return;
  if (SOURCES.test(path)) needsBuild = true;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    if (needsBuild) {
      needsBuild = false;
      try {
        await build({ quiet: true });
        console.log('↻ rebuilt tokens.css + templates/index.json');
      } catch (error) {
        console.error(`Build failed: ${error.message}`);
      }
    }
    for (const client of clients) client.write('data: reload\n\n');
  }, 150);
}
for (const dir of ['brand', 'templates', 'core', 'hub', 'config']) {
  watch(join(ROOT, dir), { recursive: true }, (_event, name) => changed(name && `${dir}/${name}`));
}

await build({ quiet: true });
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Brand Brain dev server: http://localhost:${PORT}  (hub at /hub/, generated files at /output/)`);
  console.log('Edit tokens, templates or guidelines and open pages reload.');
});
