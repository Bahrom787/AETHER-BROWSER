/**
 * Browser UI state that only lives in the window (open panels, prompts, notices).
 */
import { create } from 'zustand';
import type { AppNotice, DownloadInfo, PermissionPrompt } from '@shared/types';
import type { ContextAction } from '@shared/ipc';
import { call, on } from '@common/api';

export type SidePanel = 'ai' | 'devmode' | 'downloads' | 'media' | null;

interface UiState {
  paletteOpen: boolean;
  paletteQuery: string;
  sidePanel: SidePanel;
  findOpen: boolean;
  /** Text the find bar starts with (set when a text search in open tabs picks a page). */
  findText: string;
  revealed: boolean;
  addressFocus: number;
  sidebarCollapsed: boolean;
  maximizedPane: string | null;
  /** The floating extensions panel (a native view drawn over the page). */
  extensionsOpen: boolean;
  /** Number of open surfaces that need to draw over the page area. */
  overlays: number;
  overlayImage: string | null;
  prompts: PermissionPrompt[];
  downloads: DownloadInfo[];
  notices: AppNotice[];
  pendingAiText: ContextAction | null;
  set: (patch: Partial<Omit<UiState, 'set'>>) => void;
  togglePanel: (panel: Exclude<SidePanel, null>) => void;
  notify: (kind: AppNotice['kind'], message: string) => void;
}

export const useUi = create<UiState>((set, get) => ({
  paletteOpen: false,
  paletteQuery: '',
  sidePanel: null,
  findOpen: false,
  findText: '',
  revealed: false,
  addressFocus: 0,
  sidebarCollapsed: false,
  maximizedPane: null,
  extensionsOpen: false,
  overlays: 0,
  overlayImage: null,
  prompts: [],
  downloads: [],
  notices: [],
  pendingAiText: null,
  set: (patch) => set(patch),
  togglePanel: (panel) => set({ sidePanel: get().sidePanel === panel ? null : panel }),
  notify: (kind, message) => {
    const id = Math.random().toString(36).slice(2);
    set({ notices: [...get().notices, { id, kind, message }].slice(-3) });
    setTimeout(() => set({ notices: get().notices.filter((n) => n.id !== id) }), 4500);
  },
}));

let overlayRequest = 0;

/** Hides the page views (showing a still image of the page) while something overlaps them. */
export function pushOverlay(): () => void {
  const state = useUi.getState();
  const next = state.overlays + 1;
  state.set({ overlays: next });
  if (next === 1) {
    const request = ++overlayRequest;
    void call('views:overlay', true).then((image) => {
      if (request === overlayRequest && useUi.getState().overlays > 0) useUi.getState().set({ overlayImage: image });
    });
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const remaining = Math.max(0, useUi.getState().overlays - 1);
    useUi.getState().set({ overlays: remaining });
    if (remaining === 0) {
      overlayRequest++;
      useUi.getState().set({ overlayImage: null });
      void call('views:overlay', false);
    }
  };
}

export function startUiSync(): void {
  on('ui:revealed', (revealed) => useUi.getState().set({ revealed }));
  on('permission:prompt', (prompt) => useUi.getState().set({ prompts: [...useUi.getState().prompts.filter((p) => p.id !== prompt.id), prompt] }));
  on('permission:resolved', (id) => useUi.getState().set({ prompts: useUi.getState().prompts.filter((p) => p.id !== id) }));
  on('downloads', (downloads) => useUi.getState().set({ downloads }));
  void call('downloads:list').then((downloads) => useUi.getState().set({ downloads }));
  on('ext:panelClosed', () => useUi.getState().set({ extensionsOpen: false }));
  on('notice', (notice) => useUi.getState().notify(notice.kind, notice.message));
  on('download:started', (d) => useUi.getState().notify('info', `Downloading ${d.filename}`));
  on('context:action', (action) => useUi.getState().set({ sidePanel: 'ai', pendingAiText: action }));
}
