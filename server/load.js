/**
 * Loads brand foundations and templates from disk.
 *
 * Everything is read fresh on every call, so edits to tokens, guidelines,
 * messaging, config or templates take effect on the next tool call without
 * restarting the MCP server or your chat app.
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { p } from './paths.js';
import { fontStylesheet, tokensToCss } from '../core/tokens.js';
import { readMessaging } from './connectors/messaging.js';

const text = (path) => readFile(path, 'utf8');
const json = async (path) => JSON.parse(await text(path));

const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };

export async function toDataUri(path) {
  const mime = MIME[extname(path).toLowerCase()] ?? 'application/octet-stream';
  const bytes = await readFile(path);
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

/** Brand foundations: config, tokens, rules, voice, messaging, assets, runtime. */
export async function loadBrand() {
  const config = await json(p('config/brand-brain.config.json'));
  const tokensTree = await json(p('brand/tokens.json'));
  const [rules, voice, logoSvg, imageList, messaging] = await Promise.all([
    json(p('brand/guidelines/writing-rules.json')),
    text(p('brand/guidelines/voice-and-tone.md')),
    text(p('brand/assets/amplitude-logo.svg')),
    json(p('brand/assets/images/images.json')),
    readMessaging(config),
  ]);

  const images = await Promise.all(imageList.images.map(async (img) => ({
    ...img,
    src: existsSync(p('brand/assets/images', img.file)) ? await toDataUri(p('brand/assets/images', img.file)) : '',
  })));

  const runtime = {
    chromeCss: await text(p('core/runtime/chrome.css')),
    deckCss: await text(p('core/runtime/deck.css')),
    fitJs: await text(p('core/runtime/fit.js')),
    editorJs: await text(p('core/runtime/editor.js')),
    deckJs: await text(p('core/runtime/deck.js')),
  };

  return { config, tokensTree, rules, voice, messaging, images, logoSvg, runtime };
}

/** The `env` object the core renderer needs. */
export function renderEnv(brand) {
  return {
    tokensCss: tokensToCss(brand.tokensTree),
    fontHref: fontStylesheet(brand.tokensTree),
    runtime: brand.runtime,
    company: brand.config.company,
    assets: {
      logoSvg: brand.logoSvg,
      images: Object.fromEntries(brand.images.map((img) => [img.id, { src: img.src, alt: img.alt }])),
    },
  };
}

/** Image options as the validator expects them. */
export const imageOptions = (brand) => brand.images.map(({ id, alt, useFor }) => ({ id, alt, useFor }));

async function readFolder(dir, ext, parse) {
  if (!existsSync(dir)) return {};
  const files = (await readdir(dir)).filter((f) => f.endsWith(ext)).sort();
  const entries = await Promise.all(files.map(async (f) => [f.slice(0, -ext.length), parse(await text(join(dir, f)))]));
  return Object.fromEntries(entries);
}

/** One template folder: schema, markup, styles, per-slot prompts, examples, optional handler. */
export async function loadTemplate(id) {
  if (!/^[\w-]+$/.test(id)) return null;
  const dir = p('templates', id);
  if (!existsSync(join(dir, 'schema.json'))) return null;
  const schema = await json(join(dir, 'schema.json'));
  const template = {
    id,
    dir,
    schema,
    css: await text(join(dir, 'styles.css')),
    prompts: await readFolder(join(dir, 'prompts'), '.md', (s) => s),
    examples: await readFolder(join(dir, 'examples'), '.json', (s) => JSON.parse(s)),
    handler: null,
  };
  if (schema.kind === 'deck') {
    const files = await readFolder(join(dir, 'layouts'), '.html', (s) => s);
    template.layouts = Object.fromEntries(Object.entries(files).filter(([k]) => !k.startsWith('_')));
    template.partials = Object.fromEntries(Object.entries(files).filter(([k]) => k.startsWith('_')).map(([k, v]) => [k.slice(1), v]));
    const missing = Object.keys(schema.layouts).filter((l) => !template.layouts[l]);
    if (missing.length) throw new Error(`templates/${id}: schema lists layouts with no HTML file: ${missing.join(', ')}`);
  } else {
    template.html = await text(join(dir, 'template.html'));
  }
  // Optional per-template hook (e.g. fetch a logo before rendering).
  const handlerPath = join(dir, 'handler.js');
  if (existsSync(handlerPath)) {
    const version = (await stat(handlerPath)).mtimeMs;
    template.handler = await import(`${pathToFileURL(handlerPath).href}?v=${version}`);
  }
  return template;
}

/** Every template folder with a schema.json, available or not. */
export async function loadTemplates() {
  const dirs = (await readdir(p('templates'), { withFileTypes: true }))
    .filter((d) => d.isDirectory() && existsSync(p('templates', d.name, 'schema.json')))
    .map((d) => d.name)
    .sort();
  return Promise.all(dirs.map(loadTemplate));
}
