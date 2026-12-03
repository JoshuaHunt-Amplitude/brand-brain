/**
 * Builds an editing form from a template's slot definitions (schema.json).
 * Add a slot to a schema and it appears here automatically, with its limits.
 *
 * Values live in one state object; every field knows its path in it, e.g.
 * ['slots', 'solution_points', 1, 'title'].
 */

import { icon } from './icons.js';

export const getAt = (obj, path) => path.reduce((v, k) => (v == null ? undefined : v[k]), obj);
export function setAt(obj, path, value) {
  let target = obj;
  path.slice(0, -1).forEach((key, i) => {
    if (target[key] == null) target[key] = typeof path[i + 1] === 'number' ? [] : {};
    target = target[key];
  });
  const last = path[path.length - 1];
  // Clearing a list item keeps an empty entry: `delete` would leave a hole that
  // shifts what the fields below it point at.
  if (value === undefined) { if (Array.isArray(target)) target[last] = ''; else delete target[last]; }
  else target[last] = value;
}

/**
 * Shrink an uploaded photo so it fits in browser storage (about 5 MB for
 * everything). Anything over 2400 px on its long side, or over ~1.5 MB, is
 * redrawn smaller. SVG, GIF and video are left alone.
 * @returns {Promise<string>} a data URL
 */
export function shrinkImage(src, max = 2400) {
  if (typeof src !== 'string' || !/^data:image\/(png|jpe?g|webp)/i.test(src)) return Promise.resolve(src);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const long = Math.max(img.naturalWidth, img.naturalHeight);
      if (long <= max && src.length < 1_500_000) return resolve(src);
      const k = Math.min(1, max / long);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * k);
      canvas.height = Math.round(img.naturalHeight * k);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      // PNGs may be transparent (logos, cut-outs), so they stay PNG.
      resolve(/^data:image\/png/i.test(src) ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const child of children.flat()) if (child != null) node.append(child);
  return node;
}
export { h };

/** "Headline" plus a quiet "Optional" tag when the slot isn't required. */
const labelText = (def, name) => [def.label ?? name, def.required ? null : h('span', { class: 'opt', text: 'Optional' })];

function updateCounter(counter, def, value) {
  if (!counter) return;
  const text = String(value ?? '');
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const over = (def.maxChars && text.length > def.maxChars) || (def.maxWords && words > def.maxWords);
  const under = !over && def.minChars && text.length > 0 && text.length < def.minChars;
  counter.textContent = `${text.length}${def.maxChars ? `/${def.maxChars}` : ''}${def.maxWords ? ` · ${words}/${def.maxWords}w` : ''}`;
  counter.className = `counter${over ? ' is-over' : under ? ' is-under' : ''}`;
}

/**
 * @param {HTMLElement} root
 * @param {object} slotDefs
 * @param {object} opts
 * @param {object} opts.state       the object being edited
 * @param {Array} opts.base         path prefix, e.g. ['slots']
 * @param {object[]} opts.images    approved images
 * @param {Function} opts.onChange  (path, value, { structural }) => void
 */
export function buildForm(root, slotDefs, opts) {
  for (const [name, def] of Object.entries(slotDefs)) root.append(field(name, def, [...opts.base, name], opts));
}

function field(name, def, path, opts) {
  const id = `f-${path.join('-')}`;
  const value = getAt(opts.state, path);
  const help = def.help ? h('p', { class: 'help', text: def.help }) : null;

  if (def.type === 'locked') {
    return h('div', { class: 'field is-locked' },
      h('div', { class: 'field-head' }, h('span', { class: 'label', text: def.label ?? name }), h('span', { class: 'locked-tag', title: 'Brand-owned copy. It can’t be changed.' }, icon('lock', { size: 12 }), 'Locked')),
      h('p', { class: 'locked-value', text: def.value }));
  }

  if (def.type === 'text') {
    const long = def.multiline || (def.maxChars ?? 0) > 90;
    const counter = h('span', { class: 'counter' });
    const input = h(long ? 'textarea' : 'input', {
      id, 'data-path': JSON.stringify(path), rows: long ? Math.min(6, Math.ceil((def.maxChars ?? 120) / 60)) : null,
      placeholder: def.default ?? '', spellcheck: 'true',
      oninput: (e) => { updateCounter(counter, def, e.target.value); opts.onChange(path, e.target.value === '' ? undefined : e.target.value, {}); },
    });
    input.value = value ?? '';
    updateCounter(counter, def, value);
    input._bbCounter = { counter, def };
    return h('div', { class: 'field' },
      h('div', { class: 'field-head' }, h('label', { for: id, class: 'label' }, labelText(def, name)), counter),
      input, help);
  }

  if (def.type === 'choice' && def.options.length <= 4) {
    // A few options read better as a segmented control than a dropdown.
    const current = value ?? def.default;
    const seg = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': def.label ?? name },
      def.options.map((o) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(o === current), class: o === current ? 'is-on' : '',
        onclick: () => opts.onChange(path, o, { structural: true }), text: o,
      })));
    return h('div', { class: 'field' }, h('div', { class: 'field-head' }, h('span', { class: 'label', text: def.label ?? name })), seg, help);
  }

  if (def.type === 'choice') {
    const select = h('select', { id, onchange: (e) => opts.onChange(path, e.target.value, { structural: true }) },
      def.options.map((o) => h('option', { value: o, text: o, selected: (value ?? def.default) === o })));
    return h('div', { class: 'field' }, h('div', { class: 'field-head' }, h('label', { for: id, class: 'label', text: def.label ?? name })), select, help);
  }

  if (def.type === 'image') return imageField(name, def, path, value, opts, help);

  if (def.type === 'group') {
    const on = value != null;
    const box = h('fieldset', { class: `group${on || def.required ? '' : ' is-off'}` },
      h('legend', {}, h('span', { text: def.label ?? name }),
        def.required ? null : h('input', {
          type: 'checkbox', role: 'switch', class: 'switch', checked: on, 'aria-label': `Include ${(def.label ?? name).toLowerCase()}`,
          onchange: (e) => opts.onChange(path, e.target.checked ? {} : undefined, { structural: true }),
        })));
    if (on || def.required) buildForm(box, def.fields, { ...opts, base: path });
    if (help) box.append(help);
    return box;
  }

  if (def.type === 'list') {
    const items = Array.isArray(value) ? value : [];
    // A list of plain values has item.label; a list of objects may have a FIELD called "label".
    const itemName = (def.item?.type ? def.item.label : null) ?? 'item';
    const max = def.maxItems ?? 10;
    const min = def.minItems ?? 0;
    const box = h('fieldset', { class: 'group list' }, h('legend', {}, h('span', { text: def.label ?? name }), h('span', { class: 'legend-meta', text: `${items.length}/${max}` })));
    items.forEach((item, i) => {
      const itemPath = [...path, i];
      const row = h('div', { class: 'list-item' },
        h('div', { class: 'list-item-head' },
          h('span', { class: 'mono', text: String(i + 1).padStart(2, '0') }),
          h('button', { type: 'button', class: 'icon-btn', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0, onclick: () => { const next = [...items]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; opts.onChange(path, next, { structural: true }); } }, icon('arrowUp', { size: 14 })),
          h('button', { type: 'button', class: 'icon-btn', title: 'Remove', 'aria-label': 'Remove', disabled: items.length <= min, onclick: () => opts.onChange(path, items.filter((_, n) => n !== i), { structural: true }) }, icon('x', { size: 14 }))));
      if (def.item?.type) row.append(field(`${name}-${i}`, { ...def.item, label: `${itemName} ${i + 1}` }, itemPath, opts));
      else buildForm(row, def.item, { ...opts, base: itemPath });
      box.append(row);
    });
    box.append(h('button', {
      type: 'button', class: 'add-btn', disabled: items.length >= max,
      onclick: () => opts.onChange(path, [...items, def.item?.type ? '' : {}], { structural: true }),
    }, items.length >= max ? null : icon('plus', { size: 14 }), items.length >= max ? `Max ${max}` : `Add ${itemName.toLowerCase()}`));
    if (help) box.append(help);
    return box;
  }
  return h('p', { class: 'help', text: `Unsupported slot type: ${def.type}` });
}

function imageField(name, def, path, value, opts, help) {
  const current = typeof value === 'string' ? value : value?.option ?? (value?.src ? 'upload' : '');
  const choices = def.options === 'approved-images' ? opts.images : [];
  const grid = h('div', { class: 'image-grid', role: 'radiogroup', 'aria-label': def.label ?? name });
  const choose = (v) => opts.onChange(path, v, { structural: true });

  grid.append(h('button', { type: 'button', class: `image-choice${!current ? ' is-on' : ''}`, 'aria-pressed': String(!current), onclick: () => choose(undefined) },
    h('span', { class: 'image-none', text: def.fallback === 'wordmark' ? 'Wordmark' : 'Brand graphic' })));
  for (const img of choices) {
    grid.append(h('button', { type: 'button', class: `image-choice${current === img.id ? ' is-on' : ''}`, 'aria-pressed': String(current === img.id), title: img.useFor, onclick: () => choose(img.id) },
      h('img', { src: img.src, alt: img.alt })));
  }
  const file = h('input', {
    type: 'file', accept: def.allowVideo ? 'image/*,video/mp4,video/webm' : 'image/*', hidden: true,
    onchange: (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => shrinkImage(reader.result).then((src) => choose({ src, alt: f.name.replace(/\.[^.]+$/, ''), ...(f.type.startsWith('video/') ? { kind: 'video' } : {}) }));
      reader.readAsDataURL(f);
    },
  });
  grid.append(h('button', { type: 'button', class: `image-choice${current === 'upload' ? ' is-on' : ''}`, onclick: () => file.click() },
    current === 'upload' && !value.kind ? h('img', { src: value.src, alt: value.alt ?? '' }) : h('span', { class: 'image-none' }, icon(current === 'upload' ? 'play' : 'export', { size: 16 }), current === 'upload' ? 'Video' : 'Upload')));
  return h('div', { class: 'field' }, h('div', { class: 'field-head' }, h('span', { class: 'label' }, labelText(def, name))), grid, file, help);
}

/** Update a text field from outside (inline edits in the preview), without stealing focus. */
export function syncField(root, path, value) {
  const input = root.querySelector(`[data-path='${CSS.escape(JSON.stringify(path))}']`) ?? [...root.querySelectorAll('[data-path]')].find((el) => el.dataset.path === JSON.stringify(path));
  if (!input || document.activeElement === input) return;
  input.value = value ?? '';
  if (input._bbCounter) updateCounter(input._bbCounter.counter, input._bbCounter.def, value);
}

/**
 * Every text slot with a limit, and how full it is. Feeds the inspector's
 * fill chart, so you can see at a glance which slots are near their limit.
 */
export function fillStats(slotDefs, values, base = [], prefix = '') {
  const out = [];
  for (const [name, def] of Object.entries(slotDefs ?? {})) {
    const value = values?.[name];
    const path = [...base, name];
    const label = `${prefix}${def.label ?? name}`;
    if (def.type === 'text' && def.maxChars) {
      out.push({ path, label, len: String(value ?? '').length, max: def.maxChars, min: def.minChars ?? 0, required: !!def.required });
    } else if (def.type === 'group' && value) {
      out.push(...fillStats(def.fields, value, path, `${label} · `));
    } else if (def.type === 'list' && Array.isArray(value)) {
      value.forEach((item, i) => {
        if (def.item?.type === 'text' && def.item.maxChars) {
          out.push({ path: [...path, i], label: `${label} ${i + 1}`, len: String(item ?? '').length, max: def.item.maxChars, min: def.item.minChars ?? 0, required: true });
        } else if (!def.item?.type) {
          out.push(...fillStats(def.item, item, [...path, i], `${label} ${i + 1} · `));
        }
      });
    }
  }
  return out;
}
