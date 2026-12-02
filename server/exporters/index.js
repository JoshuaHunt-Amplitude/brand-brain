/**
 * Export formats. Each exporter takes a rendered HTML file and writes another
 * format next to it.
 *
 *   pdf   → chrome.js (headless Chrome print, after the fit check)
 *
 * To add PPTX or Google Slides later: add a file here that reads the saved
 * input JSON (output/<file>.json) and maps each slide layout onto native
 * slides, then register it below. The templates and core don't change.
 */
export { exportWithChrome } from './chrome.js';

export const formats = {
  pdf: { label: 'PDF', exporter: 'chrome.js', status: 'available' },
  png: { label: 'PNG preview', exporter: 'chrome.js', status: 'available' },
  pptx: { label: 'PowerPoint', exporter: null, status: 'planned' },
  'google-slides': { label: 'Google Slides', exporter: null, status: 'planned' },
};
