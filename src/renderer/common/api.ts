import type { AetherBridge, EventChannel, EventMap, InvokeChannel, InvokeMap } from '@shared/ipc';

/** Typed access to the preload bridge. */
export const bridge: AetherBridge = window.aether;

export function call<C extends InvokeChannel>(channel: C, ...args: Parameters<InvokeMap[C]>): Promise<Awaited<ReturnType<InvokeMap[C]>>> {
  return bridge.invoke(channel, ...args);
}

export function on<E extends EventChannel>(event: E, listener: (payload: EventMap[E]) => void): () => void {
  return bridge.on(event, listener);
}

export const platform = bridge.platform;
export const isMac = platform === 'darwin';
