/**
 * Small text helpers shared by validation, the checker and review gates.
 * Runs in Node and the browser.
 */

export function wordCount(text) {
  const words = String(text ?? '').trim().match(/\S+/g);
  return words ? words.length : 0;
}

/** Split into rough sentences for length checks. */
export function sentences(text) {
  return String(text ?? '')
    .split(/(?<=[.?!])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Cut text to maxChars at a word boundary and add an ellipsis. */
export function truncateAtWord(text, maxChars) {
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > maxChars * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.-]+$/, '')}…`;
}

export function slugify(text, fallback = 'asset') {
  const slug = String(text ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 48);
  return slug || fallback;
}

/** Normalize a lookup key: "Product Manager" → "product-manager". */
export function keyify(text) {
  return slugify(text, '');
}

/**
 * Flatten slot values into [{ path, slot, text }] for checks.
 * `slot` is the top-level slot name (used for field-scoped review gates).
 */
export function collectText(slots, prefix = '') {
  const out = [];
  const walk = (value, path, slot) => {
    if (value == null) return;
    if (typeof value === 'string') {
      if (value.trim()) out.push({ path, slot, text: value });
    } else if (Array.isArray(value)) {
      value.forEach((item, i) => walk(item, `${path}[${i}]`, slot));
    } else if (typeof value === 'object') {
      // Image values carry src data URLs; skip everything but alt text.
      if ('src' in value || 'option' in value) {
        if (value.alt) out.push({ path: `${path}.alt`, slot, text: value.alt });
        return;
      }
      for (const [key, inner] of Object.entries(value)) walk(inner, `${path}.${key}`, slot);
    }
  };
  for (const [key, value] of Object.entries(slots ?? {})) walk(value, prefix + key, key);
  return out;
}
