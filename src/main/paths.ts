import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** Directory of the built renderer files (out/renderer). */
export const RENDERER_DIR = join(here, '../renderer');
export const PRELOAD_UI = join(here, '../preload/ui.cjs');
export const PRELOAD_INTERNAL = join(here, '../preload/internal.cjs');
export const DEV_SERVER_URL = process.env['ELECTRON_RENDERER_URL'] ?? null;
export const RESOURCES_DIR = join(here, '../../resources');

/** Developer diagnostics: set AETHER_DEBUG=1 to log layout and tab events to stdout. */
export const DEBUG = process.env['AETHER_DEBUG'] === '1';
export function debugLog(...args: unknown[]): void {
  // eslint-disable-next-line no-console -- opt-in diagnostics for developers
  if (DEBUG) console.log('[aether]', ...args);
}
