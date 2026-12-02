/*
  Inline editor runtime (inlined into every output; plain script, no imports).

  - Text: only [data-slot] elements are editable. Layout, logos and graphics
    stay locked. A live counter shows each slot's limit.
  - Images: [data-slot-image] slots take a dropped or chosen file, cropped to
    the slot by CSS (object-fit: cover).
  - Standalone files get a toolbar: Edit text, Brand check, Save copy, Export PDF.
  - Inside the hub (data-mode="hub"), there's no toolbar; edits are posted to
    the parent page so its form stays in sync.
*/
(function () {
  'use strict';
  var metaEl = document.getElementById('bb-meta');
  if (!metaEl) return;
  var meta = JSON.parse(metaEl.textContent);
  var mode = meta.mode || 'standalone';
  if (mode === 'export') return;

  var root = document.documentElement;
  var isDeck = meta.kind === 'deck';
  var inHub = mode === 'hub';
  var gate = meta.gate || { triggered: [], draft: false, blockExport: false };
  var check = meta.check || null;

  // ---------- helpers ----------
  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    if (text != null) node.textContent = text;
    return node;
  }
  var toastTimer;
  function toast(message) {
    var t = document.querySelector('.bb-toast') || document.body.appendChild(el('div', { class: 'bb-toast', role: 'status' }));
    t.textContent = message;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 4200);
  }
  function post(message) {
    if (window.parent && window.parent !== window) {
      message.source = 'brand-brain';
      window.parent.postMessage(message, '*');
    }
  }
  function slideOf(node) {
    var s = node.closest('[data-slide]');
    return s ? parseInt(s.getAttribute('data-slide'), 10) : null;
  }
  function limitFor(node) {
    var key = node.getAttribute('data-slot').replace(/\.\d+(?=\.|$)/g, '.*');
    if (!isDeck) return meta.limits[key] || null;
    var slide = node.closest('[data-layout]');
    var layoutLimits = slide && meta.limits[slide.getAttribute('data-layout')];
    return (layoutLimits && layoutLimits[key]) || null;
  }
  function textOf(node) { return node.innerText.replace(/\u00a0/g, ' ').trim(); }

  var plaintextOnly = (function () {
    var d = document.createElement('div');
    try { d.contentEditable = 'plaintext-only'; return d.contentEditable === 'plaintext-only'; } catch (e) { return false; }
  })();

  // ---------- live counter ----------
  var bubble = document.body.appendChild(el('div', { class: 'bb-counter', 'aria-live': 'polite' }));
  bubble.hidden = true;

  function measure(node) {
    var lim = limitFor(node) || {};
    var text = textOf(node);
    var words = text ? text.split(/\s+/).length : 0;
    var over = (lim.maxChars && text.length > lim.maxChars) || (lim.maxWords && words > lim.maxWords);
    var under = !over && lim.minChars && text.length < lim.minChars;
    node.classList.toggle('bb-over', !!over);
    node.classList.toggle('bb-under', !!under);
    return { lim: lim, text: text, words: words, over: !!over, under: !!under };
  }

  function showCounter(node) {
    var m = measure(node);
    var parts = [m.lim.label || node.getAttribute('data-slot'), m.text.length + (m.lim.maxChars ? '/' + m.lim.maxChars : '') + ' chars'];
    if (m.lim.maxWords) parts.push(m.words + '/' + m.lim.maxWords + ' words');
    if (m.over) parts.push('too long');
    if (m.under) parts.push('too short');
    bubble.textContent = parts.join(' · ');
    bubble.className = 'bb-counter' + (m.over ? ' is-over' : m.under ? ' is-under' : '');
    var r = node.getBoundingClientRect();
    bubble.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 260)) + 'px';
    bubble.style.top = (r.top > 40 ? r.top - 26 : r.bottom + 6) + 'px';
    bubble.hidden = false;
  }

  // ---------- editing on/off ----------
  var editing = false;
  var editBtn;
  function setEditing(on) {
    editing = on;
    root.classList.toggle('bb-editing', on);
    document.querySelectorAll('[data-slot]').forEach(function (node) {
      if (on) {
        node.setAttribute('contenteditable', plaintextOnly ? 'plaintext-only' : 'true');
        node.setAttribute('spellcheck', 'true');
      } else {
        node.removeAttribute('contenteditable');
      }
    });
    document.querySelectorAll('[data-slot-image]').forEach(function (slot) {
      var btn = slot.querySelector(':scope > .bb-img-btn');
      if (on && !btn) {
        btn = el('button', { class: 'bb-img-btn', type: 'button', contenteditable: 'false' }, 'Replace ' + (slot.getAttribute('data-slot-label') || 'image').toLowerCase());
        btn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); pickFile(slot); });
        slot.appendChild(btn);
      }
    });
    if (!on) bubble.hidden = true;
    if (editBtn) editBtn.setAttribute('aria-pressed', String(on));
  }

  var fitTimer;
  function refit() {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(function () { if (window.bbFit) window.bbFit(); }, 120);
  }

  document.addEventListener('input', function (e) {
    var node = e.target.closest && e.target.closest('[data-slot]');
    if (!node || !editing) return;
    showCounter(node);
    // Some layouts repeat a slot (an ad set shows the headline in every size): keep the copies in step.
    var path = node.getAttribute('data-slot');
    document.querySelectorAll('[data-slot="' + path + '"]').forEach(function (other) {
      if (other !== node && slideOf(other) === slideOf(node)) other.textContent = textOf(node);
    });
    refit();
    post({ type: 'edit', slide: slideOf(node), path: path, value: textOf(node) });
  });
  document.addEventListener('focusin', function (e) {
    var node = e.target.closest && e.target.closest('[data-slot]');
    if (node && editing) showCounter(node);
  });
  document.addEventListener('focusout', function () { bubble.hidden = true; });
  document.addEventListener('keydown', function (e) {
    var node = e.target.closest && e.target.closest('[data-slot]');
    if (!node || !editing) return;
    var lim = limitFor(node) || {};
    if (e.key === 'Escape' || (e.key === 'Enter' && !lim.multiline)) { e.preventDefault(); node.blur(); }
  });
  document.addEventListener('paste', function (e) {
    var node = e.target.closest && e.target.closest('[data-slot]');
    if (!node || !editing || plaintextOnly) return;
    e.preventDefault();
    document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain'));
  });

  // ---------- image slots ----------
  function pickFile(slot) {
    var input = el('input', { type: 'file', accept: slot.hasAttribute('data-allow-video') ? 'image/*,video/mp4,video/webm' : 'image/*' });
    input.addEventListener('change', function () { if (input.files[0]) placeFile(slot, input.files[0]); });
    input.click();
  }
  function placeFile(slot, file) {
    var isVideo = /^video\//.test(file.type);
    if (!/^image\//.test(file.type) && !(isVideo && slot.hasAttribute('data-allow-video'))) {
      toast(isVideo ? 'Video isn’t allowed in this slot. Use an image.' : 'That file type isn’t allowed here. Use an image.');
      return;
    }
    if (file.size > 25 * 1024 * 1024) { toast('Files must be under 25 MB.'); return; }
    var reader = new FileReader();
    reader.onload = function () { setMedia(slot, reader.result, isVideo ? 'video' : 'image', file.name.replace(/\.[^.]+$/, '')); };
    reader.readAsDataURL(file);
  }
  function setMedia(slot, src, kind, alt) {
    Array.prototype.slice.call(slot.childNodes).forEach(function (child) {
      if (!(child.classList && child.classList.contains('bb-img-btn'))) slot.removeChild(child);
    });
    var media;
    if (kind === 'video') {
      media = el('video', { muted: '', loop: '', autoplay: '', playsinline: '' });
      media.muted = true;
    } else {
      media = el('img', { alt: alt || '' });
    }
    media.src = src;
    slot.insertBefore(media, slot.firstChild);
    refit();
    post({ type: 'image', slide: slideOf(slot), path: slot.getAttribute('data-slot-image'), src: src, kind: kind, alt: alt || '' });
  }
  document.addEventListener('dragover', function (e) {
    var slot = editing && e.target.closest && e.target.closest('[data-slot-image]');
    if (!slot) return;
    e.preventDefault();
    slot.classList.add('bb-drop');
  });
  document.addEventListener('dragleave', function (e) {
    var slot = e.target.closest && e.target.closest('[data-slot-image]');
    if (slot) slot.classList.remove('bb-drop');
  });
  document.addEventListener('drop', function (e) {
    var slot = editing && e.target.closest && e.target.closest('[data-slot-image]');
    if (!slot) return;
    e.preventDefault();
    slot.classList.remove('bb-drop');
    if (e.dataTransfer.files[0]) placeFile(slot, e.dataTransfer.files[0]);
  });

  // ---------- save + export ----------
  function saveCopy() {
    var clone = root.cloneNode(true);
    clone.querySelectorAll('.bb-toolbar, .bb-panel, .bb-counter, .bb-toast, .bb-img-btn, .bb-deck-controls, .bb-notes-panel')
      .forEach(function (n) { n.parentNode.removeChild(n); });
    clone.querySelectorAll('[contenteditable]').forEach(function (n) { n.removeAttribute('contenteditable'); n.removeAttribute('spellcheck'); });
    clone.classList.remove('bb-editing');
    var blob = new Blob(['<!doctype html>\n' + clone.outerHTML], { type: 'text/html' });
    var a = el('a', { href: URL.createObjectURL(blob), download: (meta.fileBase || 'brand-asset') + '-edited.html' });
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('Saved a copy with your edits.');
  }

  function exportPdf() {
    if (gate.blockExport) {
      openPanel(true);
      toast('Export is blocked until the brand team reviews this. Ask in ' + (meta.channel || 'the brand channel') + '.');
      return;
    }
    var fit = window.bbFit ? window.bbFit() : { ok: true };
    if (!fit.ok) {
      var where = fit.overflowing.map(function (o) { return o.region; }).join(', ');
      toast('Some text doesn’t fit (' + where + '). Shorten it before exporting.');
      return;
    }
    setEditing(false);
    window.print();
  }

  // ---------- brand check panel ----------
  var panel;
  var checkBtn;
  function openPanel(force) {
    if (!panel) return;
    panel.hidden = force ? false : !panel.hidden;
    if (checkBtn) checkBtn.setAttribute('aria-pressed', String(!panel.hidden));
  }
  function buildPanel() {
    panel = el('div', { class: 'bb-panel', role: 'dialog', 'aria-label': 'Brand check' });
    panel.hidden = true;
    if (gate.triggered && gate.triggered.length) {
      panel.appendChild(el('h3', null, 'Needs brand review'));
      var gl = panel.appendChild(el('ul'));
      gate.triggered.forEach(function (g) {
        var li = gl.appendChild(el('li', { class: 'is-gate' }));
        li.appendChild(el('div', null, g.label + ' (matched “' + g.keyword + '”)'));
        li.appendChild(el('div', { class: 'bb-fix' }, g.message));
      });
    }
    if (check) {
      panel.appendChild(el('h3', null, 'Brand check: ' + check.score + '/100 at generation'));
      var list = panel.appendChild(el('ul'));
      if (!check.issues.length) list.appendChild(el('li', null, 'No issues.'));
      check.issues.forEach(function (i) {
        var li = list.appendChild(el('li', { class: 'is-' + i.level }));
        li.appendChild(el('div', { class: 'bb-path' }, i.level + ' · ' + i.path));
        li.appendChild(el('div', null, i.message));
        if (i.fix) li.appendChild(el('div', { class: 'bb-fix' }, i.fix));
      });
    }
    var fitHead = panel.appendChild(el('h3', null, 'Layout fit'));
    var fitList = panel.appendChild(el('ul', { class: 'bb-fit-list' }));
    document.addEventListener('bb:fit', function (e) {
      fitList.textContent = '';
      fitHead.textContent = e.detail.ok ? 'Layout fit: everything fits' : 'Layout fit: overflow';
      e.detail.overflowing.forEach(function (o) {
        var li = fitList.appendChild(el('li', { class: 'is-error' }));
        li.appendChild(el('div', null, o.region + ': ' + o.reason));
      });
      e.detail.adjusted.forEach(function (a) {
        fitList.appendChild(el('li', null, a.slot + ' was set one size smaller' + (a.step > 1 ? ' (' + a.step + ' steps)' : '') + ' to fit.'));
      });
    });
    document.body.appendChild(panel);
  }

  // ---------- toolbar (standalone files) ----------
  function buildToolbar() {
    var bar = el('div', { class: 'bb-toolbar', role: 'toolbar', 'aria-label': 'Brand Brain' });
    var left = bar.appendChild(el('div', { class: 'bb-tb-group' }));
    left.appendChild(el('span', { class: 'bb-tb-title' }, 'Brand Brain'));
    left.appendChild(el('span', { class: 'bb-tb-sub' }, meta.templateName + (meta.title ? ' · ' + meta.title : '')));
    if (gate.draft) left.appendChild(el('span', { class: 'bb-chip is-draft' }, gate.blockExport ? 'Draft · export blocked' : 'Draft'));
    if (check) left.appendChild(el('span', { class: 'bb-chip is-hide-narrow ' + (check.pass ? 'is-ok' : 'is-warn') }, 'Score ' + check.score));
    var fitChip = left.appendChild(el('span', { class: 'bb-chip is-hide-narrow' }, 'Checking fit'));
    document.addEventListener('bb:fit', function (e) {
      fitChip.textContent = e.detail.ok ? 'Fits' : 'Overflow';
      fitChip.className = 'bb-chip is-hide-narrow ' + (e.detail.ok ? 'is-ok' : 'is-error');
    });

    var right = bar.appendChild(el('div', { class: 'bb-tb-group' }));
    editBtn = right.appendChild(el('button', { class: 'bb-btn', type: 'button', 'aria-pressed': 'false', title: 'Edit text and images (structure stays locked)' }, 'Edit'));
    editBtn.addEventListener('click', function () { setEditing(!editing); });
    checkBtn = right.appendChild(el('button', { class: 'bb-btn', type: 'button', 'aria-pressed': 'false' }, 'Brand check'));
    checkBtn.addEventListener('click', function () { openPanel(); });
    var saveBtn = right.appendChild(el('button', { class: 'bb-btn', type: 'button', title: 'Download this file with your edits' }, 'Save copy'));
    saveBtn.addEventListener('click', saveCopy);
    var pdfBtn = right.appendChild(el('button', { class: 'bb-btn is-primary', type: 'button', title: 'Opens the print dialog: choose Save as PDF' }, 'Export PDF'));
    if (gate.blockExport) pdfBtn.setAttribute('aria-disabled', 'true');
    pdfBtn.addEventListener('click', exportPdf);
    document.body.insertBefore(bar, document.body.firstChild);
  }

  if (inHub) {
    setEditing(true);
    // Let the hub's command palette open even while the preview has focus.
    document.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); post({ type: 'shortcut', key: 'k' }); }
    });
    document.addEventListener('bb:fit', function (e) { post({ type: 'fit', report: e.detail }); });
    if (window.__bbFit) post({ type: 'fit', report: window.__bbFit });
  } else {
    buildToolbar();
    buildPanel();
  }
  window.bbEditor = { setEditing: setEditing, saveCopy: saveCopy, exportPdf: exportPdf };
})();
