import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { AetherBridge, EventChannel, InvokeChannel } from '@shared/ipc';

/**
 * Builds a minimal, allow-listed bridge. The page never receives ipcRenderer itself:
 * only `invoke` for known channels and `on` for known events.
 */
export function exposeBridge(key: string, channels: readonly InvokeChannel[], events: readonly EventChannel[]): void {
  const allowed = new Set<string>(channels);
  const allowedEvents = new Set<string>(events);
  const bridge: AetherBridge = {
    invoke: ((channel: InvokeChannel, ...args: unknown[]) => {
      if (!allowed.has(channel)) return Promise.reject(new Error(`Channel not allowed: ${channel}`));
      return ipcRenderer.invoke(`aether:${channel}`, ...args);
    }) as AetherBridge['invoke'],
    on: ((event: EventChannel, listener: (payload: unknown) => void) => {
      if (!allowedEvents.has(event)) throw new Error(`Event not allowed: ${event}`);
      const wrapped = (_e: IpcRendererEvent, payload: unknown) => listener(payload);
      ipcRenderer.on(`aether-event:${event}`, wrapped);
      return () => {
        ipcRenderer.removeListener(`aether-event:${event}`, wrapped);
      };
    }) as AetherBridge['on'],
    platform: process.platform,
  };
  contextBridge.exposeInMainWorld(key, bridge);
}
