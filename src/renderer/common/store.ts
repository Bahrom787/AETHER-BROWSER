/**
 * Shared live state for the browser UI and internal pages: the browser snapshot, settings and
 * the OS colour scheme, kept in sync with the main process through push events.
 */
import { create } from 'zustand';
import type { BrowserSnapshot } from '@shared/types';
import type { Settings, SettingsPatch } from '@shared/settings';
import { call, on } from './api';

interface CoreState {
  snapshot: BrowserSnapshot | null;
  settings: Settings | null;
  systemDark: boolean;
  ready: boolean;
  updateSettings: (patch: SettingsPatch) => Promise<void>;
  replaceSection: <K extends keyof Settings>(key: K, value: Settings[K]) => Promise<void>;
}

export const useCore = create<CoreState>((set) => ({
  snapshot: null,
  settings: null,
  systemDark: true,
  ready: false,
  updateSettings: async (patch) => {
    const next = await call('settings:update', patch);
    set({ settings: next });
  },
  replaceSection: async (key, value) => {
    const next = await call('settings:replaceSection', key, value);
    set({ settings: next });
  },
}));

let started = false;

export function startCoreSync(): void {
  if (started) return;
  started = true;
  on('state', (snapshot) => useCore.setState({ snapshot }));
  on('settings', (settings) => useCore.setState({ settings }));
  on('system:theme', (systemDark) => useCore.setState({ systemDark }));
  void Promise.all([call('state:get'), call('settings:get'), call('settings:systemDark')]).then(([snapshot, settings, systemDark]) =>
    useCore.setState({ snapshot, settings, systemDark, ready: true }),
  );
}

export function useSettings(): Settings | null {
  return useCore((s) => s.settings);
}
