/**
 * Preload attached to every tab. It only exposes the internal API on aether:// pages,
 * so ordinary websites get nothing at all. The main process re-checks the sender URL
 * on every call, this check only keeps the API out of reach in the first place.
 */
import { INTERNAL_CHANNELS, INTERNAL_EVENTS } from '@shared/ipc';
import { exposeBridge } from './bridge';

// The preload runs in a sandboxed renderer; only the two DOM properties used here are declared.
const page = globalThis as unknown as { location: { protocol: string }; top: unknown };

if (page.location.protocol === 'aether:' && page.top === page) {
  exposeBridge('aether', INTERNAL_CHANNELS, INTERNAL_EVENTS);
}
