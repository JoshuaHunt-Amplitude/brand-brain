/**
 * Small UI pieces shared by the hub views: saved preferences, toasts,
 * collapsible inspector sections, popover menus and the ⌘K command palette.
 */
import { h } from './form.js';
import { icon } from './icons.js';

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const modKey = isMac ? '⌘' : 'Ctrl ';

/** localStorage with a prefix; fails quietly (private windows, blocked storage). */
export const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(`brand-brain:${key}`)); } catch { return null; } },
  /** Returns false when the browser refused (storage full or blocked), so callers can say so. */
  set(key, value) { try { localStorage.setItem(`brand-brain:${key}`, JSON.stringify(value)); return true; } catch { return false; } },
};

export const kbd = (text) => h('kbd', { text });

/** True while the user is typing somewhere (so single-key shortcuts stay out of the way). */
export function isTyping(target = document.activeElement) {
  return !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

// ---------------------------------------------------------------------------
// Toast: one at a time, optional action button (e.g. Undo)
// ---------------------------------------------------------------------------
let toastTimer;
export function toast(message, { action, onAction, timeout = 4500 } = {}) {
  const t = document.querySelector('.toast') ?? document.body.appendChild(h('div', { class: 'toast glass', role: 'status' }));
  t.innerHTML = '';
  t.append(h('span', { text: message }));
  if (action) {
    t.append(h('button', { type: 'button', class: 'toast-action', onclick: () => { t.hidden = true; onAction?.(); } }, action));
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, action ? timeout + 2500 : timeout);
}
/** Hide the toast now (a view calls this on cleanup so an Undo can't act on a view that's gone). */
export function hideToast() {
  clearTimeout(toastTimer);
  const t = document.querySelector('.toast');
  if (t) t.hidden = true;
}

// ---------------------------------------------------------------------------
// Collapsible section (inspector + sidebar). Open/closed is remembered.
// ---------------------------------------------------------------------------
export function section(id, title, body, { meta = '', actions = null, className = '' } = {}) {
  let collapsed = store.get(`section:${id}`) === 'closed';
  const titleEl = h('span', { class: 'sec-title', text: title });
  const metaEl = h('span', { class: 'sec-meta', text: meta });
  const bodyEl = h('div', { class: 'sec-body' }, body);
  const head = h('button', { type: 'button', class: 'sec-head', 'aria-expanded': String(!collapsed) },
    titleEl, metaEl, icon('chevronDown', { size: 14, className: 'sec-chev' }));
  const el = h('section', { class: `sec ${className}`, 'data-section': id }, h('div', { class: 'sec-bar' }, head, actions), bodyEl);
  const apply = () => {
    el.classList.toggle('is-collapsed', collapsed);
    head.setAttribute('aria-expanded', String(!collapsed));
    bodyEl.hidden = collapsed;
  };
  head.addEventListener('click', () => { collapsed = !collapsed; store.set(`section:${id}`, collapsed ? 'closed' : 'open'); apply(); });
  apply();
  el.body = bodyEl;
  el.setTitle = (text) => { titleEl.textContent = text; };
  el.setMeta = (text) => { metaEl.textContent = text; };
  el.open = () => { if (collapsed) head.click(); };
  return el;
}

// ---------------------------------------------------------------------------
// Popover menu anchored to a button
// ---------------------------------------------------------------------------
let closeOpenMenu = null;
export function closeMenu() { closeOpenMenu?.(); }

/**
 * @param {HTMLElement} anchor
 * @param {Array<Item | {heading}> | (() => Array<Item | {heading}>)} items
 *   Item: { label, icon?, hint?, active?, disabled?, run, check? }
 *   `check: true` makes a multi-select row: a checkbox on the left, and
 *   picking it toggles in place and keeps the menu open. Pass `items` as a
 *   function so the menu can re-read every row's state after each toggle.
 * @param {{ align?: 'start'|'end', onClose?: () => void }} opts
 */
export function menu(anchor, items, { align = 'start', onClose } = {}) {
  const wasOpen = anchor.getAttribute('aria-expanded') === 'true';
  closeMenu();
  if (wasOpen) return;
  const read = () => (typeof items === 'function' ? items() : items);
  let rows = []; // [{ el, item }] for every row that isn't a heading
  const buttons = [];
  const panel = h('div', { class: 'menu glass', role: 'menu' }, read().map((item) => {
    if (item.heading) return h('div', { class: 'menu-heading', text: item.heading });
    const row = { item };
    const b = h('button', { type: 'button', role: item.check ? 'menuitemcheckbox' : 'menuitem', 'aria-checked': item.check ? String(!!item.active) : null,
      class: `menu-item${item.check ? ' is-check' : ''}${item.active ? ' is-on' : ''}`, disabled: !!item.disabled,
      onclick: () => {
        if (!row.item.check) { closeMenu(); row.item.run(); return; }
        row.item.run();
        sync();
      } },
      item.check ? h('span', { class: 'menu-box', 'aria-hidden': 'true' }, icon('check', { size: 11 })) : null,
      item.icon ? (typeof item.icon === 'string' ? icon(item.icon) : item.icon) : null,
      h('span', { class: 'menu-label', text: item.label }),
      item.hint ? h('span', { class: 'menu-hint', text: item.hint }) : null,
      item.check ? null : icon('check', { size: 14, className: 'menu-check' }));
    row.el = b;
    rows.push(row);
    buttons.push(b);
    return b;
  }));
  /** After a toggle: re-read the items and update each row in place (so the checkbox animates). */
  const sync = () => {
    const next = read().filter((item) => !item.heading);
    next.forEach((item, i) => {
      const row = rows[i];
      if (!row) return;
      row.item = item;
      row.el.classList.toggle('is-on', !!item.active);
      if (item.check) row.el.setAttribute('aria-checked', String(!!item.active));
    });
  };
  document.body.append(panel);
  anchor.setAttribute('aria-expanded', 'true');

  const r = anchor.getBoundingClientRect();
  const pw = panel.offsetWidth;
  const ph = panel.offsetHeight;
  let top = r.bottom + 6;
  if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6);
  let left = align === 'end' ? r.right - pw : r.left;
  left = Math.max(8, Math.min(left, window.innerWidth - pw - 8));
  panel.style.top = `${top}px`;
  panel.style.left = `${left}px`;

  const onDown = (e) => { if (!panel.contains(e.target) && !anchor.contains(e.target)) closeMenu(); };
  const onKey = (e) => {
    const i = buttons.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(); anchor.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); buttons[(i + 1) % buttons.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); buttons[(i - 1 + buttons.length) % buttons.length]?.focus(); }
  };
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', closeMenu);
  closeOpenMenu = () => {
    panel.remove();
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('blur', closeMenu);
    closeOpenMenu = null;
    rows = [];
    onClose?.();
  };
  (buttons.find((b) => b.classList.contains('is-on')) ?? buttons[0])?.focus();
}

// ---------------------------------------------------------------------------
// Command palette (⌘K). Views add their own commands with registerCommands.
// ---------------------------------------------------------------------------
const sources = new Set();
/** @param {() => Array<{group, label, icon?, hint?, keywords?, run}>} fn  returns an unregister function */
export function registerCommands(fn) {
  sources.add(fn);
  return () => sources.delete(fn);
}

let paletteEl = null;
export function togglePalette() {
  if (paletteEl) closePalette();
  else openPalette();
}
function closePalette() {
  paletteEl?.remove();
  paletteEl = null;
}

export function openPalette() {
  // Never stack the palette on a dialog (it would sit behind the modal's focus trap).
  if (document.querySelector('dialog[open]')) return;
  closeMenu();
  const returnFocus = document.activeElement;
  // Newest source first, so the current view's actions sit above navigation.
  const commands = [...sources].reverse().flatMap((fn) => fn());
  const input = h('input', { class: 'pal-input', type: 'text', placeholder: 'Type a command or search…', 'aria-label': 'Search commands', autocomplete: 'off', spellcheck: 'false' });
  const list = h('div', { class: 'pal-list', role: 'listbox' });
  const footer = h('div', { class: 'pal-foot' },
    h('span', {}, kbd('↑'), kbd('↓'), ' to move'), h('span', {}, kbd('↵'), ' to run'), h('span', {}, kbd('esc'), ' to close'));
  const panel = h('div', { class: 'pal glass', role: 'dialog', 'aria-label': 'Command palette' },
    h('div', { class: 'pal-search' }, icon('search', { size: 16 }), input), list, footer);
  paletteEl = h('div', { class: 'pal-backdrop', onpointerdown: (e) => { if (e.target === paletteEl) close(); } }, panel);
  document.body.append(paletteEl);

  let shown = [];
  let active = 0;
  function close() {
    closePalette();
    if (returnFocus?.isConnected) returnFocus.focus?.();
  }
  function run(cmd) {
    closePalette();
    cmd.run();
  }
  function draw() {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    shown = commands.filter((c) => {
      const hay = `${c.group} ${c.label} ${c.keywords ?? ''}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    active = Math.min(active, Math.max(0, shown.length - 1));
    list.innerHTML = '';
    if (!shown.length) list.append(h('p', { class: 'pal-empty', text: 'No matching commands.' }));
    let group;
    shown.forEach((c, i) => {
      if (c.group !== group) {
        group = c.group;
        list.append(h('div', { class: 'pal-group', text: group }));
      }
      list.append(h('button', {
        type: 'button', role: 'option', class: `pal-item${i === active ? ' is-active' : ''}`, 'aria-selected': String(i === active),
        onpointermove: () => { if (active !== i) { active = i; mark(); } },
        onclick: () => run(c),
      }, icon(c.icon ?? 'chevronRight'), h('span', { class: 'pal-label', text: c.label }), c.hint ? h('span', { class: 'pal-hint', text: c.hint }) : null));
    });
  }
  function mark() {
    list.querySelectorAll('.pal-item').forEach((b, i) => {
      b.classList.toggle('is-active', i === active);
      b.setAttribute('aria-selected', String(i === active));
      if (i === active) b.scrollIntoView({ block: 'nearest' });
    });
  }
  input.addEventListener('input', () => { active = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(shown.length - 1, active + 1); mark(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); mark(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (shown[active]) run(shown[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') e.preventDefault(); // keep focus in the palette (it's modal)
  });
  draw();
  input.focus();
}

window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    togglePalette();
  }
});
