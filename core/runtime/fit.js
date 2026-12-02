/*
  Auto-fit runtime (inlined into every output; plain script, no imports).

  1. Shrink: elements with data-fit-steps try each approved smaller type size
     until they fit (in data-fit-lines lines, or inside their box).
  2. Check: every [data-region] box and every page/slide must not overflow.

  The result goes on <html data-fit="ok|overflow"> and window.__bbFit, which
  the PDF exporter reads. Nothing is ever silently cut off: overflow is
  reported back so the copy can be shortened.
*/
(function () {
  'use strict';

  function lineCount(el) {
    var style = getComputedStyle(el);
    var lh = parseFloat(style.lineHeight);
    if (!lh) lh = parseFloat(style.fontSize) * 1.2;
    return Math.round(el.scrollHeight / lh);
  }

  function boxFits(el) {
    return el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1;
  }

  function fits(el) {
    var maxLines = parseInt(el.getAttribute('data-fit-lines'), 10);
    if (maxLines) return lineCount(el) <= maxLines;
    return boxFits(el);
  }

  function slotsInside(region) {
    var r = region.getBoundingClientRect();
    var cut = [];
    region.querySelectorAll('[data-slot]').forEach(function (el) {
      var b = el.getBoundingClientRect();
      if (b.bottom > r.bottom + 1 || b.right > r.right + 1) cut.push(el.getAttribute('data-slot'));
    });
    return cut;
  }

  function where(el) {
    var slide = el.closest && el.closest('[data-slide]');
    return slide ? 'slide ' + (parseInt(slide.getAttribute('data-slide'), 10) + 1) + ': ' : '';
  }

  function fitAll() {
    var report = { ok: true, adjusted: [], overflowing: [] };

    document.querySelectorAll('[data-overflow]').forEach(function (el) { el.removeAttribute('data-overflow'); });

    // 1. Shrink text through approved sizes.
    document.querySelectorAll('[data-fit-steps]').forEach(function (el) {
      var steps = el.getAttribute('data-fit-steps').split('|');
      el.style.fontSize = '';
      var used = 0;
      while (!fits(el) && used < steps.length) {
        el.style.fontSize = steps[used];
        used++;
      }
      if (used) report.adjusted.push({ slot: where(el) + el.getAttribute('data-slot'), step: used });
      if (!fits(el)) {
        report.ok = false;
        el.setAttribute('data-overflow', 'true');
        report.overflowing.push({ region: where(el) + el.getAttribute('data-slot'), slots: [el.getAttribute('data-slot')], reason: 'too many lines even at the smallest approved size' });
      }
    });

    // 2. Regions and pages must not overflow.
    document.querySelectorAll('[data-region], .slide').forEach(function (region) {
      if (boxFits(region)) return;
      report.ok = false;
      region.setAttribute('data-overflow', 'true');
      report.overflowing.push({
        region: where(region) + (region.getAttribute('data-region') || 'slide'),
        slots: slotsInside(region),
        reason: 'content is taller than its box',
      });
    });

    document.documentElement.setAttribute('data-fit', report.ok ? 'ok' : 'overflow');
    window.__bbFit = report;
    document.dispatchEvent(new CustomEvent('bb:fit', { detail: report }));
    return report;
  }

  window.bbFit = fitAll;
  var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  // Run once now (layout without web fonts), then again once fonts load.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fitAll);
  else fitAll();
  ready.then(function () { fitAll(); document.documentElement.setAttribute('data-fonts', 'ready'); });
})();
