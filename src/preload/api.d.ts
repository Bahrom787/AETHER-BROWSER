import type { AetherBridge } from '../shared/ipc';

declare global {
  interface Window {
    aether: AetherBridge;
  }
}
export {};
