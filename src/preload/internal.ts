/**
 * Preload attached to every tab. It only exposes the internal API on aether:// pages,
 * so ordinary websites get nothing at all. The main process re-checks the sender URL
 * on every call, this check only keeps the API out of reach in the first place.
 */
import { INTERNAL_CHANNELS, INTERNAL_EVENTS, PANEL_CHANNELS, PANEL_EVENTS } from '@shared/ipc';
import { PANEL_PAGE } from '@shared/url';
import { exposeBridge } from './bridge';

// The preload runs in a sandboxed renderer; only the two DOM properties used here are declared.
const page = globalThis as unknown as { location: { protocol: string; hostname: string }; top: unknown };

if (page.location.protocol === 'aether:' && page.top === page) {
  // The extensions panel reuses this preload; the main process gives it fewer channels.
  const panel = page.location.hostname === PANEL_PAGE;
  exposeBridge('aether', panel ? PANEL_CHANNELS : INTERNAL_CHANNELS, panel ? PANEL_EVENTS : INTERNAL_EVENTS);
}
