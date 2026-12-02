/**
 * Optional template hook: runs before validation and rendering.
 * The one-pager uses it to fetch the target company's logo.
 *
 * Any template folder can include a handler.js exporting
 *   prepare(input, { config }) → { input, notes }
 * The core server code doesn't need to change.
 */
import { fetchLogo } from '../../server/connectors/logo.js';

export async function prepare(input, { config }) {
  const notes = [];
  const slots = { ...(input.slots ?? {}) };
  const settings = config.connectors?.logoFetch ?? {};

  if (slots.target_logo) {
    notes.push('Logo: using the logo you provided.');
  } else if (!input.target_domain) {
    notes.push('Logo: no target_domain given, so the company name is set as a wordmark. Pass target_domain (e.g. "northwind.com") to fetch the real logo, or drop the logo file onto the logo slot in the preview.');
  } else if (settings.enabled === false) {
    notes.push('Logo: logo lookup is turned off in config, so the company name is set as a wordmark.');
  } else {
    const logo = await fetchLogo(input.target_domain, { timeoutMs: settings.timeoutMs, maxBytes: settings.maxBytes, name: slots.target_name });
    if (logo.src) {
      slots.target_logo = { src: logo.src, alt: logo.alt };
      notes.push(`Logo: found on ${logo.from}. Ask the user to check it's the right mark; they can drop in a different file in the preview.`);
    } else {
      notes.push(`Logo: ${logo.error}. Used the company name as a wordmark instead; the user can drop the logo file onto the logo slot in the preview.`);
    }
  }
  return { input: { ...input, slots }, notes };
}
