/**
 * Messaging connector: where approved messaging comes from.
 *
 * Today: a local JSON file (config.connectors.messaging.path). It's read on
 * every call, so the "latest version" is always what's on disk, and the
 * file's modified time is reported as "last synced".
 *
 * Later: add a "google-doc" type here that fetches the messaging doc (or a
 * scheduled sync that writes this same JSON shape). Nothing else changes.
 */
import { readFile, stat } from 'node:fs/promises';
import { p } from '../paths.js';

export async function readMessaging(config) {
  const settings = config.connectors?.messaging ?? {};
  if (settings.enabled === false) {
    return { $status: 'Messaging connector is turned off in config.', company: { name: config.company, oneLiner: '' }, products: {}, personas: {}, industries: {} };
  }
  if (settings.type !== 'local-file') {
    throw new Error(`Messaging connector type "${settings.type}" isn't built yet. Use "local-file" in config/brand-brain.config.json.`);
  }
  const path = p(settings.path ?? 'brand/messaging/messaging.json');
  const [raw, info] = await Promise.all([readFile(path, 'utf8'), stat(path)]);
  const data = JSON.parse(raw);
  data.lastSynced = info.mtime.toISOString();
  return data;
}
