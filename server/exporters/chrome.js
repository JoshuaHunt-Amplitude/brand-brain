/**
 * Export via headless Google Chrome (playwright-core uses the Chrome already
 * installed on this Mac, so there's no extra browser download).
 *
 * One pass does three things:
 *   1. Runs the auto-fit check inside the real page (fonts loaded).
 *   2. Prints a PDF, only if everything fits and export isn't blocked.
 *   3. Takes a JPEG preview (a single page, or the slide grid for decks).
 *
 * New formats (PNG sets, PPTX, Google Slides) plug in as new exporters next
 * to this one; see exporters/index.js.
 */
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

async function launch() {
  try {
    return await chromium.launch({ channel: 'chrome' });
  } catch (first) {
    try {
      return await chromium.launch();
    } catch {
      throw new Error(`PDF export needs Google Chrome installed (${first.message.split('\n')[0]}).`);
    }
  }
}

const HIDE_CHROME = '.bb-toolbar, .bb-deck-controls, .bb-notes-panel, .bb-counter, .bb-toast { display: none !important; }';

/**
 * @param {string} htmlPath
 * @param {object} opts
 * @param {'document'|'deck'} opts.kind
 * @param {string|null} opts.pdfPath   where to write the PDF (null = no PDF)
 * @param {boolean} [opts.screenshot]
 * @returns {Promise<{ fit: object, pdfPath: string|null, preview: Buffer|null, pdfSkipped?: string }>}
 */
export async function exportWithChrome(htmlPath, { kind, pdfPath, screenshot = true }) {
  const browser = await launch();
  try {
    const page = await browser.newPage({
      viewport: kind === 'deck' ? { width: 1920, height: 1080 } : { width: 1000, height: 1300 },
      deviceScaleFactor: 1,
    });
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load', timeout: 30000 });
    // Web fonts change line breaks, so wait for them (but don't hang offline).
    await page.waitForFunction(() => document.documentElement.getAttribute('data-fonts') === 'ready', null, { timeout: 8000 }).catch(() => {});
    const fit = await page.evaluate(() => (window.bbFit ? window.bbFit() : { ok: true, adjusted: [], overflowing: [] }));

    let writtenPdf = null;
    let pdfSkipped;
    if (pdfPath && fit.ok) {
      await page.pdf({ path: pdfPath, preferCSSPageSize: true, printBackground: true });
      writtenPdf = pdfPath;
    } else if (pdfPath) {
      pdfSkipped = 'layout overflow';
    }

    let preview = null;
    if (screenshot) {
      await page.addStyleTag({ content: HIDE_CHROME });
      if (kind === 'deck') {
        await page.setViewportSize({ width: 1600, height: 1000 });
        await page.evaluate(() => window.bbDeck && window.bbDeck.toggleOverview(true));
        await page.waitForTimeout(150);
        preview = await page.screenshot({ fullPage: true, type: 'jpeg', quality: 72 });
      } else {
        preview = await page.locator('.page').first().screenshot({ type: 'jpeg', quality: 80 });
      }
    }
    return { fit, pdfPath: writtenPdf, preview, pdfSkipped };
  } finally {
    await browser.close();
  }
}
