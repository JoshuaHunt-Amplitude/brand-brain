/**
 * Template engine: fills brand-owned HTML templates with slot content.
 *
 * Templates use a small, Mustache-style syntax:
 *
 *   {{headline}}                 text, HTML-escaped (always safe)
 *   {{quote.name}}               dotted paths into objects
 *   {{#solution_points}}...{{/solution_points}}
 *                                repeat for each item in a list (or show once if truthy)
 *   {{^quote}}...{{/quote}}      show only when the value is empty or missing
 *   {{.}}                        the current item, inside a list of plain strings
 *   {{@number}} / {{@index}}     1-based / 0-based position inside a list
 *   {{{brand.logo}}}             raw HTML. Only allowed for trusted, brand-owned
 *                                values (brand.*, graphic.*), never for AI-written slots.
 *   {{> footer}}                 insert a shared partial (e.g. deck/layouts/_footer.html)
 *
 * Runs in Node (MCP server) and in the browser (hub): no imports, no Node APIs.
 */

const TAG = /\{\{\{\s*([\w.@-]+)\s*\}\}\}|\{\{\s*([#^/>]?)\s*([\w.@-]+)\s*\}\}/g;

/** Raw (unescaped) output is only allowed for these trusted namespaces. */
const RAW_ALLOWED = /^(brand|graphic)\./;

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Turn template text into a tree of text / variable / section nodes. */
function parse(template, name = 'template') {
  const root = { type: 'root', children: [] };
  const stack = [root];
  let last = 0;
  let match;
  TAG.lastIndex = 0;

  while ((match = TAG.exec(template))) {
    const top = stack[stack.length - 1];
    if (match.index > last) top.children.push({ type: 'text', value: template.slice(last, match.index) });
    last = TAG.lastIndex;

    const [, rawName, sigil, tagName] = match;
    if (rawName) {
      if (!RAW_ALLOWED.test(rawName)) {
        throw new Error(`${name}: {{{${rawName}}}} is not allowed. Raw HTML is only for brand.* and graphic.* values; use {{${rawName}}} instead.`);
      }
      top.children.push({ type: 'raw', name: rawName });
    } else if (sigil === '#' || sigil === '^') {
      const node = { type: sigil === '#' ? 'section' : 'inverted', name: tagName, children: [] };
      top.children.push(node);
      stack.push(node);
    } else if (sigil === '>') {
      top.children.push({ type: 'partial', name: tagName });
    } else if (sigil === '/') {
      if (top.name !== tagName) {
        throw new Error(`${name}: {{/${tagName}}} doesn't match the open {{#${top.name ?? '?'}}}.`);
      }
      stack.pop();
    } else {
      top.children.push({ type: 'var', name: tagName });
    }
  }
  if (last < template.length) stack[stack.length - 1].children.push({ type: 'text', value: template.slice(last) });
  if (stack.length > 1) throw new Error(`${name}: {{#${stack[stack.length - 1].name}}} is never closed.`);
  return root;
}

/** Look a name up through the context stack, innermost first. */
function lookup(name, stack) {
  const top = stack[stack.length - 1];
  if (name === '.') return top.data;
  if (name.startsWith('@')) return top.meta?.[name];

  const [first, ...rest] = name.split('.');
  for (let i = stack.length - 1; i >= 0; i--) {
    const data = stack[i].data;
    if (data !== null && typeof data === 'object' && first in data) {
      return rest.reduce((value, key) => (value == null ? undefined : value[key]), data[first]);
    }
  }
  return undefined;
}

function isEmpty(value) {
  return value === undefined || value === null || value === false || value === '' ||
    (Array.isArray(value) && value.length === 0);
}

function renderNodes(nodes, stack, partials) {
  let out = '';
  for (const node of nodes) {
    if (node.type === 'text') out += node.value;
    else if (node.type === 'partial') {
      const partial = partials?.[node.name];
      if (partial === undefined) throw new Error(`Partial "${node.name}" not found.`);
      out += renderNodes(parse(partial, node.name).children, stack, partials);
    }
    else if (node.type === 'var') out += escapeHtml(lookup(node.name, stack));
    else if (node.type === 'raw') out += String(lookup(node.name, stack) ?? '');
    else if (node.type === 'inverted') {
      if (isEmpty(lookup(node.name, stack))) out += renderNodes(node.children, stack, partials);
    } else if (node.type === 'section') {
      const value = lookup(node.name, stack);
      if (isEmpty(value)) continue;
      if (Array.isArray(value)) {
        value.forEach((item, index) => {
          out += renderNodes(node.children, [...stack, { data: item, meta: { '@index': index, '@number': index + 1 } }], partials);
        });
      } else if (typeof value === 'object') {
        out += renderNodes(node.children, [...stack, { data: value, meta: stack[stack.length - 1].meta }], partials);
      } else {
        out += renderNodes(node.children, stack, partials);
      }
    }
  }
  return out;
}

/**
 * Fill a template with data.
 * @param {string} template    HTML with {{tags}}
 * @param {object} data        slot values plus brand/graphic helpers
 * @param {string} [name]      template name, used in error messages
 * @param {object} [partials]  { name: templateText } for {{> name}}
 */
export function fill(template, data, name, partials) {
  return renderNodes(parse(template, name).children, [{ data, meta: {} }], partials);
}
