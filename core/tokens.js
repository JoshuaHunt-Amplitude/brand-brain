/**
 * Design tokens → CSS custom properties.
 *
 * tokens.json uses the W3C design-tokens shape: every token is an object with
 * a "$value" (and usually a "$type"). Groups nest freely. A token's CSS name is
 * its path joined with dashes:
 *
 *   color.surface.page  →  --color-surface-page
 *
 * A value like "{color.core.amp-blue}" points at another token and becomes
 * var(--color-core-amp-blue), so changing the core value updates everything
 * that references it. That's what makes a rebrand a one-file change.
 *
 * Runs in Node and the browser.
 */

/** Walk the token tree and return a flat list of tokens. */
export function flattenTokens(tree, path = []) {
  const out = [];
  for (const [key, node] of Object.entries(tree)) {
    if (key.startsWith('$') || node === null || typeof node !== 'object') continue;
    const here = [...path, key];
    if ('$value' in node) {
      out.push({
        path: here.join('.'),
        name: here.join('-'),
        value: node.$value,
        type: node.$type ?? 'unknown',
        description: node.$description ?? '',
      });
    } else {
      out.push(...flattenTokens(node, here));
    }
  }
  return out;
}

/** "{color.core.amp-blue}" → "var(--color-core-amp-blue)" */
export function resolveRefs(value) {
  return String(value).replace(/\{([\w.-]+)\}/g, (_, ref) => `var(--${ref.replace(/\./g, '-')})`);
}

/** Follow references all the way down to a literal value (used for swatches and SVG art). */
export function resolveLiteral(tokens, path, seen = new Set()) {
  const token = tokens.find((t) => t.path === path);
  if (!token) return undefined;
  const match = String(token.value).match(/^\{([\w.-]+)\}$/);
  if (!match) return token.value;
  if (seen.has(path)) throw new Error(`Token loop at ${path}`);
  seen.add(path);
  return resolveLiteral(tokens, match[1], seen);
}

/** Build the :root { --token: value } stylesheet. URL-type tokens are skipped. */
export function tokensToCss(tree) {
  const lines = flattenTokens(tree)
    .filter((t) => t.type !== 'url')
    .map((t) => `  --${t.name}: ${resolveRefs(t.value)};`);
  return [
    '/* GENERATED from brand/tokens.json. Do not edit by hand: change tokens.json and run `npm run build`. */',
    ':root {',
    ...lines,
    '}',
    '',
  ].join('\n');
}

/** The web-font stylesheet URL, if tokens.json defines one. */
export function fontStylesheet(tree) {
  return tree?.font?.source?.$value ?? null;
}
