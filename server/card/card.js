/*
  Brand Brain's in-chat card: an MCP App, shown by Claude and ChatGPT when a
  generate_* tool runs. Plain browser script (no imports): the MCP Apps
  library is inlined above it as window.McpApps (see server/card.js).

  Inline:      the asset, four facts (format, brand check, status, version),
               two actions: Open and Export PDF.
  Fullscreen:  the same asset, editable (text and images; layout stays
               locked), the brand check, Save, Export PDF and Done.

  The card only talks to the asset page inside it by postMessage, and to
  Brand Brain through tools only it can call: view_asset, save_asset_edits,
  export_asset. After a save it tells the model what changed, so "now make it
  shorter" starts from the edited copy.
*/
(function () {
  'use strict';
  var Apps = window.McpApps;
  var root = document.documentElement;
  var app = new Apps.App({ name: 'Brand Brain', version: '1.0.0' }, { availableDisplayModes: ['inline', 'fullscreen'] }, { autoResize: true });

  // ---------- state ----------
  var asset = null;   // facts about the asset on screen (from the tool result, then from saves)
  var input = null;   // the generate_* call's arguments, while the draft is being made
  var mode = 'inline';
  var slide = 0;
  var frame = null;
  var edits = new Map();
  var images = new Map();
  var saving = null;

  // ---------- helpers ----------
  function h(tag, attrs) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'text') node.textContent = v;
      else if (k === 'html') node.innerHTML = v;
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) if (arguments[i] != null) node.append(arguments[i]);
    return node;
  }
  var ICONS = {
    open: '<path d="M8.5 3.5h-3a2 2 0 0 0-2 2v3M20.5 8.5v-3a2 2 0 0 0-2-2h-3M3.5 15.5v3a2 2 0 0 0 2 2h3M15.5 20.5h3a2 2 0 0 0 2-2v-3"/>',
    download: '<path d="M12 3.5v11"/><path d="m7.5 10 4.5 4.5 4.5-4.5"/><path d="M4.5 20.5h15"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
    pen: '<path d="M14.5 5.5 18.5 9.5"/><path d="M4.5 19.5 5.5 15 16 4.5a2.1 2.1 0 0 1 3 3L8.5 18z"/>',
  };
  function icon(name, size) {
    var s = size || 15;
    return h('span', { 'aria-hidden': 'true', style: 'display:inline-flex', html: '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + '</svg>' });
  }
  function textOf(result) {
    var c = (result && result.content) || [];
    for (var i = 0; i < c.length; i++) if (c[i].type === 'text') return c[i].text;
    return '';
  }
  function post(message) {
    if (frame && frame.contentWindow) { message.source = 'brand-brain-hub'; frame.contentWindow.postMessage(message, '*'); }
  }
  var dirty = function () { return edits.size > 0 || images.size > 0; };

  // ---------- layout ----------
  var stage = h('div', { class: 'stage', onclick: function (e) { if (mode === 'inline' && asset && !e.target.closest('.nav')) openFull(); } });
  var sizer = h('div', { class: 'sizer' });
  var navCount = h('span', { text: '' });
  var navPrev = h('button', { type: 'button', 'aria-label': 'Previous slide', onclick: function () { go(slide - 1); } }, icon('left', 14));
  var navNext = h('button', { type: 'button', 'aria-label': 'Next slide', onclick: function () { go(slide + 1); } }, icon('right', 14));
  var nav = h('div', { class: 'nav', hidden: true }, navPrev, navCount, navNext);
  stage.append(sizer, nav);

  var side = h('aside', { class: 'side', 'aria-label': 'Brand check' });
  var workspace = h('div', { class: 'workspace' }, stage, side);

  var titleEl = h('p', { class: 'title', text: 'Brand Brain' });
  var factsEl = h('ul', { class: 'facts' });
  var flashEl = null;
  var titles = h('div', { class: 'titles' }, titleEl, factsEl);

  var unsaved = h('span', { class: 'unsaved only-full', hidden: true }, h('span', { class: 'dot' }), h('span', { text: 'Unsaved changes' }));
  var saveBtn = h('button', { type: 'button', class: 'btn only-full', hidden: true, onclick: function () { save(); } }, h('span', { text: 'Save' }));
  var openBtn = h('button', { type: 'button', class: 'btn is-primary only-inline', disabled: true, onclick: function () { openFull(); } }, icon('open'), h('span', { text: 'Open' }));
  var exportBtn = h('button', { type: 'button', class: 'btn', disabled: true, onclick: function () { exportPdf(); } }, icon('download'), h('span', { text: 'Export PDF' }));
  var doneBtn = h('button', { type: 'button', class: 'btn is-primary only-full', onclick: function () { closeFull(); } }, h('span', { text: 'Done' }));
  var actions = h('div', { class: 'actions' }, unsaved, saveBtn, openBtn, exportBtn, doneBtn);
  var bodyEl = h('div', { class: 'body' }, titles, actions);

  var card = h('div', { class: 'card' }, workspace, bodyEl);
  var toastEl = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' });
  document.body.append(card, toastEl);

  function layout() {
    if (!asset) return;
    var W = asset.size.width;
    var H = asset.size.height;
    var full = mode === 'fullscreen';
    var tall = H / W > 1.2;
    var sw = stage.clientWidth;
    var s;
    if (!full) {
      // Decks fill the card edge to edge; pages sit on a backdrop, at most 420px tall.
      var pad = asset.kind === 'deck' ? 0 : 20;
      var boxH = asset.kind === 'deck' ? Math.round(sw * H / W) : Math.min(Math.round((sw - pad * 2) * H / W) + pad * 2, tall ? 420 : 460);
      stage.style.setProperty('--stage-h', boxH + 'px');
      s = Math.min((sw - pad * 2) / W, (boxH - pad * 2) / H);
    } else {
      var padF = 32;
      var sh = stage.clientHeight - (asset.kind === 'deck' ? 48 : 0);
      s = tall ? Math.min((sw - padF * 2) / W, 1.25) : Math.min((sw - padF * 2) / W, (sh - padF * 2) / H);
    }
    s = Math.max(0.05, s);
    stage.classList.toggle('is-scroll', full && tall);
    sizer.style.width = Math.round(W * s) + 'px';
    sizer.style.height = Math.round(H * s) + 'px';
    sizer.classList.toggle('page-shadow', asset.kind !== 'deck' || full);
    if (frame) frame.style.transform = 'scale(' + s + ')';
    post({ type: 'scale', value: s });
  }
  new ResizeObserver(function () { layout(); }).observe(stage);

  // ---------- facts ----------
  function fact(text, className) { return h('li', { class: className || null }, text); }
  function showFacts() {
    if (!asset) return;
    titleEl.textContent = asset.title || asset.format;
    factsEl.replaceChildren(
      fact(asset.format + (asset.slides ? ' · ' + asset.slides + ' slides' : '')),
      h('li', {}, h('span', { text: 'Brand check ' }), h('span', { class: 'score', text: String(asset.score) })),
      h('li', { class: 'is-' + asset.status.id }, h('span', { class: 'dot' }), h('span', { text: asset.status.label })),
      fact('v' + asset.version));
    factsEl.hidden = false;
    if (flashEl) { flashEl.remove(); flashEl = null; }
    openBtn.disabled = false;
    exportBtn.disabled = !asset.exportable;
    exportBtn.title = asset.exportable ? 'Download the PDF' : (asset.exportNote || '');
    showSide();
  }
  function showSide() {
    var list = h('ul', { class: 'issues' });
    (asset.issues || []).forEach(function (i) {
      list.append(h('li', {}, h('span', { class: 'dot is-' + i.level }), h('span', { text: i.message })));
    });
    side.replaceChildren(
      h('section', {},
        h('h2', { text: 'Brand check' }),
        h('p', { class: 'big-score' }, String(asset.score), h('small', { text: ' / 100' })),
        asset.issueCount ? list : h('p', { text: 'No issues.' }),
        asset.issueCount > (asset.issues || []).length ? h('p', { text: '…and ' + (asset.issueCount - asset.issues.length) + ' more.' }) : null),
      h('section', {},
        h('h2', { text: 'Editing' }),
        h('p', { text: 'Click any text to change it. Point at a picture to replace it. The layout, logos and colors stay locked.' })),
      h('section', {},
        h('h2', { text: 'Versions' }),
        h('p', { text: 'Save makes a new version. The chat is told what you changed, so you can keep asking for edits there.' })));
  }

  // A short message: in the facts line when inline, a toast in fullscreen.
  var toastTimer;
  function flash(message, isError) {
    clearTimeout(toastTimer);
    if (mode === 'fullscreen') {
      toastEl.textContent = message;
      toastEl.classList.add('is-on');
      toastTimer = setTimeout(function () { toastEl.classList.remove('is-on'); }, isError ? 6000 : 3200);
      return;
    }
    if (flashEl) flashEl.remove();
    flashEl = h('p', { class: 'flash' + (isError ? ' is-error' : ''), role: 'status', text: message });
    factsEl.hidden = true;
    titles.append(flashEl);
    toastTimer = setTimeout(function () { if (flashEl) flashEl.remove(); flashEl = null; factsEl.hidden = false; }, isError ? 6000 : 3200);
  }

  function busy(btn, on) { btn.disabled = on || (btn === exportBtn && asset && !asset.exportable); btn.classList.toggle('is-busy', on); }

  // ---------- states before the asset ----------
  function showLoading(args) {
    var isDeck = !!(args && args.slides);
    stage.style.setProperty('--stage-h', '220px');
    sizer.replaceChildren(h('div', { class: 'skeleton' }, h('div', { class: 'skeleton-page', style: isDeck ? '--sk-ratio: 16 / 9; --sk-w: 62%' : '--sk-ratio: 8.5 / 11; --sk-w: 28%' })));
    sizer.style.width = '100%';
    sizer.style.height = '100%';
    titleEl.textContent = (args && ((args.deck && args.deck.title) || (args.slots && args.slots.target_name))) || 'Brand Brain';
    factsEl.replaceChildren(h('li', { class: 'working', text: 'Drafting from approved messaging…' }));
  }
  function showNote(message) {
    var note = h('div', { class: 'note' }, icon('info', 16), h('span', { text: message }));
    card.replaceWith(note);
    card = note;
  }

  // ---------- the asset ----------
  async function loadView() {
    var res = await app.callServerTool({ name: 'view_asset', arguments: { id: asset.id } });
    if (res.isError || !res.structuredContent) { flash(textOf(res) || 'Couldn’t load the preview.', true); return; }
    asset = res.structuredContent.asset || asset;
    showFacts();
    frame = h('iframe', { title: asset.format + ' preview', tabindex: mode === 'fullscreen' ? null : '-1', style: 'width:' + asset.size.width + 'px;height:' + asset.size.height + 'px' });
    frame.addEventListener('load', function () {
      post({ type: 'editing', on: mode === 'fullscreen' });
      if (asset.kind === 'deck') post({ type: 'goto', index: slide });
      layout();
    });
    frame.srcdoc = res.structuredContent.html;
    sizer.replaceChildren(frame);
    nav.hidden = asset.kind !== 'deck' || !asset.slides || asset.slides < 2;
    updateNav();
    layout();
  }

  function go(i) {
    if (!asset || !asset.slides) return;
    slide = Math.max(0, Math.min(asset.slides - 1, i));
    post({ type: 'goto', index: slide });
    updateNav();
  }
  function updateNav() {
    if (!asset || !asset.slides) return;
    navCount.textContent = (slide + 1) + ' / ' + asset.slides;
    navPrev.disabled = slide === 0;
    navNext.disabled = slide >= asset.slides - 1;
  }

  // Messages from the asset page: edits, replaced images, slide changes.
  window.addEventListener('message', function (e) {
    if (!frame || e.source !== frame.contentWindow) return;
    var d = e.data;
    if (!d || d.source !== 'brand-brain') return;
    if (d.type === 'edit') {
      edits.set((d.slide || 0) + '|' + d.path, { slide: d.slide == null ? undefined : d.slide, path: d.path, value: d.value });
      showDirty();
    } else if (d.type === 'image') {
      if (String(d.src).length > 4000000) { flash('That image is too big to save from the chat. Use one under 3 MB.', true); return; }
      images.set((d.slide || 0) + '|' + d.path, { slide: d.slide == null ? undefined : d.slide, path: d.path, src: d.src, alt: d.alt || '', kind: d.kind });
      showDirty();
    } else if (d.type === 'slide' && typeof d.index === 'number') {
      slide = d.index;
      updateNav();
    }
  });
  function showDirty() {
    unsaved.hidden = !dirty();
    saveBtn.hidden = !dirty();
  }

  // ---------- actions ----------
  async function openFull() {
    var ctx = app.getHostContext() || {};
    var modes = ctx.availableDisplayModes || [];
    if (modes.length && modes.indexOf('fullscreen') === -1) { flash('This chat app can’t open the editor full screen. Ask for changes in the chat instead.', true); return; }
    try {
      var r = await app.requestDisplayMode({ mode: 'fullscreen' });
      setMode(r.mode);
    } catch (err) {
      flash('Couldn’t open full screen.', true);
    }
  }
  async function closeFull() {
    if (!(await save())) return;
    try {
      var r = await app.requestDisplayMode({ mode: 'inline' });
      setMode(r.mode);
    } catch (err) {
      setMode('inline');
    }
  }
  function setMode(next) {
    if (!next || next === mode) return;
    var wasFull = mode === 'fullscreen';
    mode = next;
    root.classList.toggle('is-full', mode === 'fullscreen');
    toastEl.classList.remove('is-on');
    if (frame) frame.setAttribute('tabindex', mode === 'fullscreen' ? '0' : '-1');
    post({ type: 'editing', on: mode === 'fullscreen' });
    if (wasFull && dirty()) save(); // left fullscreen from the host's own controls
    requestAnimationFrame(layout);
  }

  function changeLine(c) {
    var where = (c.slide ? 'slide ' + c.slide + ' · ' : '') + c.path;
    return '- ' + where + ': "' + (c.before || '') + '" → "' + c.after + '"';
  }
  function contextFor(result) {
    var a = result.asset;
    return [
      'The user edited "' + a.title + '" (' + a.format + ') by hand in the Brand Brain card. It is now v' + a.version + ' (asset id ' + a.id + ').',
      'Changes:',
      result.changes.map(changeLine).join('\n'),
      'Brand check ' + a.score + '/100. Status: ' + a.status.label + '.',
      'If they ask for more changes, start from this version, not the earlier one. Its current input:',
      JSON.stringify(result.input),
    ].join('\n');
  }

  /** Save edits as a new version. Resolves true when there's nothing left unsaved. */
  function save() {
    if (!dirty()) return Promise.resolve(true);
    if (saving) return saving;
    busy(saveBtn, true);
    var sent = { edits: Array.from(edits.values()), images: Array.from(images.values()) };
    saving = app.callServerTool({ name: 'save_asset_edits', arguments: { id: asset.id, edits: sent.edits, images: sent.images } })
      .then(function (res) {
        var sc = res.structuredContent || {};
        if (res.isError || !sc.ok) {
          var why = sc.issues && sc.issues.length ? sc.issues.map(function (i) { return i.message; }).join(' ') : (sc.message || textOf(res) || 'Couldn’t save.');
          flash('Not saved: ' + why, true);
          return false;
        }
        edits.clear();
        images.clear();
        showDirty();
        if (sc.unchanged) return true;
        asset = sc.asset;
        showFacts();
        flash('Saved as v' + asset.version + '.');
        var caps = app.getHostCapabilities() || {};
        if (caps.updateModelContext) {
          app.updateModelContext({ content: [{ type: 'text', text: contextFor(sc) }] }).catch(function () {});
        }
        return true;
      })
      .catch(function (err) { flash('Couldn’t save: ' + (err && err.message ? err.message : 'no answer from Brand Brain.'), true); return false; })
      .finally(function () { saving = null; busy(saveBtn, false); });
    return saving;
  }

  async function exportPdf() {
    if (!asset) return;
    busy(exportBtn, true);
    try {
      if (!(await save())) return;
      var res = await app.callServerTool({ name: 'export_asset', arguments: { id: asset.id } });
      if (res.isError || !res.structuredContent) { flash(textOf(res) || 'Couldn’t export.', true); return; }
      var f = res.structuredContent;
      var caps = app.getHostCapabilities() || {};
      if (caps.downloadFile) {
        var r = await app.downloadFile({ contents: [{ type: 'resource', resource: { uri: 'file:///' + f.name, mimeType: f.mimeType, blob: f.data } }] });
        flash(r && r.isError ? 'Download cancelled.' : 'Exported ' + f.name + '.', r && r.isError);
      } else {
        flash('The PDF is on your computer: ' + f.path);
      }
    } catch (err) {
      flash('Couldn’t export: ' + (err && err.message ? err.message : 'no answer from Brand Brain.'), true);
    } finally {
      busy(exportBtn, false);
    }
  }

  // ---------- host ----------
  function applyContext(ctx) {
    if (!ctx) return;
    if (ctx.theme) Apps.applyDocumentTheme(ctx.theme);
    if (ctx.styles && ctx.styles.variables) Apps.applyHostStyleVariables(ctx.styles.variables);
    if (ctx.styles && ctx.styles.css && ctx.styles.css.fonts) Apps.applyHostFonts(ctx.styles.css.fonts);
    if (ctx.displayMode) setMode(ctx.displayMode);
  }

  app.ontoolinput = function (params) {
    input = params.arguments || {};
    if (!asset) showLoading(input);
  };
  app.ontoolresult = function (result) {
    var sc = result.structuredContent;
    if (sc && sc.asset) {
      asset = sc.asset;
      slide = 0;
      showFacts();
      loadView().catch(function (err) { flash('Couldn’t load the preview: ' + err.message, true); });
      return;
    }
    // No asset: the copy went back to be rewritten (a new card follows), or there's no template for this.
    var text = textOf(result).split('\n')[0];
    if (result.isError && /^NOT GENERATED/.test(text)) showNote('Brand Brain sent the copy back to be rewritten so it fits the layout.');
    else showNote(text || 'Brand Brain didn’t make an asset this time.');
  };
  app.ontoolcancelled = function () { if (!asset) showNote('Cancelled.'); };
  app.onhostcontextchanged = applyContext;
  app.onteardown = async function () { await save(); return {}; };

  showLoading(null);
  app.connect().then(function () { applyContext(app.getHostContext()); }).catch(function (err) {
    showNote('This chat app couldn’t start the Brand Brain card (' + (err && err.message ? err.message : 'no host') + ').');
  });
})();
