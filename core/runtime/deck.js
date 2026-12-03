/*
  Deck player runtime (inlined into deck outputs; plain script, no imports).

  Keys:  → / Space / PageDown  next      ← / PageUp  previous
         Home / End            first/last
         N  speaker notes       O  overview grid       F  present (full screen)
  URL:   #3 opens slide 3, #overview opens the grid.
  In the hub, the parent page drives it with postMessage({ type: 'goto', index }).
*/
(function () {
  'use strict';
  var root = document.documentElement;
  var meta = JSON.parse(document.getElementById('bb-meta').textContent);
  var mode = meta.mode || 'standalone';
  var deckEl = document.querySelector('.deck');
  var stage = document.querySelector('.deck-stage');
  var slides = Array.prototype.slice.call(document.querySelectorAll('.deck-stage .slide'));
  if (!deckEl || !slides.length) return;

  var W = 1920;
  var H = 1080;
  var index = 0;
  var counter;
  var notesPanel;
  var notesBody;

  // Reveal order = position in the layout.
  slides.forEach(function (slide) {
    slide.querySelectorAll('[data-reveal]').forEach(function (node, i) { node.style.setProperty('--reveal-i', i); });
  });

  function layout() {
    if (root.classList.contains('bb-overview')) return;
    var top = mode === 'standalone' && !root.classList.contains('bb-presenting') && document.querySelector('.bb-toolbar') ? 56 : 0;
    var bottom = root.classList.contains('bb-notes') && notesPanel ? notesPanel.offsetHeight : 0;
    deckEl.style.top = top + 'px';
    deckEl.style.bottom = bottom + 'px';
    var pad = mode === 'standalone' && !root.classList.contains('bb-presenting') ? 48 : 0;
    var scale = Math.min((deckEl.clientWidth - pad) / W, (deckEl.clientHeight - pad) / H);
    stage.style.setProperty('--deck-scale', String(Math.max(scale, 0.05)));
  }

  function post(message) {
    if (window.parent && window.parent !== window) {
      message.source = 'brand-brain';
      window.parent.postMessage(message, '*');
    }
  }

  function go(i, options) {
    index = Math.max(0, Math.min(slides.length - 1, i));
    slides.forEach(function (slide, n) {
      slide.classList.toggle('is-active', n === index);
      slide.setAttribute('aria-hidden', n === index ? 'false' : 'true');
    });
    if (counter) counter.textContent = (index + 1) + ' / ' + slides.length;
    if (notesBody) {
      var notes = slides[index].querySelector('.slide-notes');
      notesBody.textContent = (notes && notes.textContent.trim()) || 'No speaker notes for this slide.';
    }
    if (!(options && options.silent)) {
      if (mode === 'standalone' && !root.classList.contains('bb-overview')) history.replaceState(null, '', '#' + (index + 1));
      post({ type: 'slide', index: index });
    }
  }

  function toggleNotes(force) {
    root.classList.toggle('bb-notes', force === undefined ? !root.classList.contains('bb-notes') : force);
    if (notesBtn) notesBtn.setAttribute('aria-pressed', String(root.classList.contains('bb-notes')));
    layout();
  }

  function toggleOverview(force) {
    var on = force === undefined ? !root.classList.contains('bb-overview') : force;
    root.classList.toggle('bb-overview', on);
    if (gridBtn) gridBtn.setAttribute('aria-pressed', String(on));
    if (on) {
      slides[index].scrollIntoView({ block: 'center' });
    } else {
      layout();
      go(index);
    }
  }

  function present() {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    if (root.requestFullscreen) root.requestFullscreen().catch(function () {});
  }
  document.addEventListener('fullscreenchange', function () {
    root.classList.toggle('bb-presenting', !!document.fullscreenElement);
    if (document.fullscreenElement) toggleOverview(false);
    layout();
  });

  document.addEventListener('keydown', function (e) {
    var t = e.target;
    if (t.isContentEditable || /^(input|textarea|select|button)$/i.test(t.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
    var key = e.key;
    if (key === 'ArrowRight' || key === 'PageDown' || key === ' ') { e.preventDefault(); go(index + 1); }
    else if (key === 'ArrowLeft' || key === 'PageUp') { e.preventDefault(); go(index - 1); }
    else if (key === 'Home') go(0);
    else if (key === 'End') go(slides.length - 1);
    else if (mode !== 'standalone') return; // N, O and F belong to the standalone file
    else if (key === 'n' || key === 'N') toggleNotes();
    else if (key === 'o' || key === 'O') toggleOverview();
    else if (key === 'f' || key === 'F') present();
    else if (key === 'Escape' && root.classList.contains('bb-overview')) toggleOverview(false);
  });

  // Overview: click a slide to open it.
  stage.addEventListener('click', function (e) {
    if (!root.classList.contains('bb-overview') || root.classList.contains('bb-editing')) return;
    var slide = e.target.closest('.slide');
    if (slide) { index = slides.indexOf(slide); toggleOverview(false); }
  });

  // The hub page drives the preview.
  window.addEventListener('message', function (e) {
    var data = e.data || {};
    if (data.source !== 'brand-brain-hub') return;
    if (data.type === 'goto') go(data.index, { silent: true });
  });

  // ---------- controls (standalone files) ----------
  var notesBtn;
  var gridBtn;
  function button(label, title, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.title = title;
    b.addEventListener('click', onClick);
    return b;
  }
  if (mode === 'standalone') {
    var controls = document.createElement('div');
    controls.className = 'bb-deck-controls';
    controls.appendChild(button('‹', 'Previous (←)', function () { go(index - 1); }));
    counter = document.createElement('span');
    counter.className = 'bb-deck-count';
    controls.appendChild(counter);
    controls.appendChild(button('›', 'Next (→)', function () { go(index + 1); }));
    notesBtn = controls.appendChild(button('Notes', 'Speaker notes (N)', function () { toggleNotes(); }));
    gridBtn = controls.appendChild(button('Grid', 'All slides (O)', function () { toggleOverview(); }));
    controls.appendChild(button('Present', 'Full screen (F)', present));
    document.body.appendChild(controls);

    notesPanel = document.createElement('section');
    notesPanel.className = 'bb-notes-panel';
    notesPanel.setAttribute('aria-label', 'Speaker notes');
    var heading = document.createElement('h4');
    heading.textContent = 'Speaker notes';
    notesBody = document.createElement('div');
    notesPanel.appendChild(heading);
    notesPanel.appendChild(notesBody);
    document.body.appendChild(notesPanel);
  }

  window.addEventListener('resize', layout);
  var hash = (location.hash || '').slice(1);
  var start = parseInt(hash, 10);
  go(isNaN(start) ? 0 : start - 1, { silent: true });
  // Wait a frame so the editor's toolbar exists before measuring.
  requestAnimationFrame(function () {
    layout();
    if (hash === 'overview') toggleOverview(true);
  });
  window.bbDeck = { go: go, toggleNotes: toggleNotes, toggleOverview: toggleOverview };
})();
