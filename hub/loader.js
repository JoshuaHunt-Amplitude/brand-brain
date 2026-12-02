/**
 * Browser version of server/load.js: fetches the same brand files and
 * templates over HTTP, so the hub renders with exactly the same engine and
 * the same files as the MCP server. Works on GitHub Pages or `npm run dev`.
 */
import { fontStylesheet, tokensToCss } from '../core/tokens.js';

const ROOT = new URL('../', import.meta.url);
const url = (path) => new URL(path, ROOT).href;

async function get(path, as = 'text') {
  const res = await fetch(url(path), { cache: 'no-store' });
  if (!res.ok) throw new Error(`Couldn't load ${path} (${res.status})`);
  return as === 'json' ? res.json() : res.text();
}

export async function loadBrand() {
  const [config, tokensTree, rules, voice, messaging, imageList, logoSvg, manifest, chromeCss, deckCss, fitJs, editorJs, deckJs] = await Promise.all([
    get('config/brand-brain.config.json', 'json'),
    get('brand/tokens.json', 'json'),
    get('brand/guidelines/writing-rules.json', 'json'),
    get('brand/guidelines/voice-and-tone.md'),
    get('brand/messaging/messaging.json', 'json'),
    get('brand/assets/images/images.json', 'json'),
    get('brand/assets/amplitude-logo.svg'),
    get('templates/index.json', 'json'),
    get('core/runtime/chrome.css'),
    get('core/runtime/deck.css'),
    get('core/runtime/fit.js'),
    get('core/runtime/editor.js'),
    get('core/runtime/deck.js'),
  ]);
  // Approved images load from their real URLs (the iframe preview shares this base URL).
  const images = imageList.images.map((img) => ({ ...img, src: url(`brand/assets/images/${img.file}`) }));
  return {
    config, tokensTree, rules, voice, messaging, images, logoSvg, manifest,
    runtime: { chromeCss, deckCss, fitJs, editorJs, deckJs },
  };
}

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

const cache = new Map();
export async function loadTemplate(entry) {
  if (cache.has(entry.id)) return cache.get(entry.id);
  const base = `templates/${entry.id}/`;
  const schema = await get(`${base}schema.json`, 'json');
  const template = { id: entry.id, schema, css: await get(`${base}styles.css`), prompts: {}, examples: {} };
  await Promise.all([
    ...entry.prompts.map(async (name) => { template.prompts[name] = await get(`${base}prompts/${name}.md`); }),
    ...entry.examples.map(async (name) => { template.examples[name] = await get(`${base}examples/${name}.json`, 'json'); }),
  ]);
  if (schema.kind === 'deck') {
    template.layouts = {};
    template.partials = {};
    await Promise.all(entry.layoutFiles.map(async (name) => {
      const html = await get(`${base}layouts/${name}.html`);
      if (name.startsWith('_')) template.partials[name.slice(1)] = html;
      else template.layouts[name] = html;
    }));
  } else {
    template.html = await get(`${base}template.html`);
  }
  cache.set(entry.id, template);
  return template;
}

/** Sample gallery: fictional people and assets (see gallery/sample-gallery.json). */
export async function loadGallery() {
  return get('gallery/sample-gallery.json', 'json');
}
