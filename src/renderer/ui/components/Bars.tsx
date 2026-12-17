/**
 * Thin bars that sit between the toolbar and the page: bookmarks, find in page, permission
 * prompts, notices and the exit hint for full-screen modes.
 */
import { Bell, Camera, ChevronDown, ChevronUp, Folder, MapPin, Mic, MonitorUp, X, Info, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { BookmarkNode, PermissionPrompt, TabState } from '@shared/types';
import { formatAccelerator } from '@shared/commands';
import { effectiveKeybindings } from '@shared/settings';
import { displayUrl } from '@shared/url';
import { call, platform } from '@common/api';
import { useCore } from '@common/store';
import { useOverlay } from '../hooks';
import { useUi } from '../store';

function faviconFor(url: string | null): string | null {
  if (!url || !/^https?:/.test(url)) return null;
  try {
    return `${new URL(url).origin}/favicon.ico`;
  } catch {
    return null;
  }
}

function BookmarkFolder({ folder, all }: { folder: BookmarkNode; all: BookmarkNode[] }) {
  const [open, setOpen] = useState(false);
  useOverlay(open);
  const children = all.filter((b) => b.parentId === folder.id).sort((a, b) => a.position - b.position);
  return (
    <div className="relative">
      <button className="ae-btn !h-6 !px-2 text-[12px]" onClick={() => setOpen(!open)} onBlur={() => setTimeout(() => setOpen(false), 150)}>
        <Folder size={13} /> {folder.title}
      </button>
      {open ? (
        <div className="absolute top-full left-0 mt-1 glass-solid rounded-[var(--ae-radius-sm)] p-1 min-w-[220px] max-h-[360px] overflow-y-auto z-50">
          {children.length === 0 ? <div className="text-xs text-muted px-3 py-2">Empty folder</div> : null}
          {children.map((b) =>
            b.type === 'bookmark' && b.url ? (
              <button
                key={b.id}
                className="ae-btn w-full !justify-start !h-7 text-[12px]"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setOpen(false);
                  void call('tab:navigate', null, b.url as string);
                }}
              >
                <span className="truncate-1">{b.title || displayUrl(b.url)}</span>
              </button>
            ) : (
              <div key={b.id} className="px-3 py-1 text-[11px] text-muted">
                {b.title}
              </div>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}

export function BookmarksBar() {
  const [items, setItems] = useState<BookmarkNode[]>([]);
  const snapshot = useCore((s) => s.snapshot);
  useEffect(() => {
    void call('bookmarks:list').then(setItems);
  }, [snapshot?.tabs.length]);
  useEffect(() => {
    const refresh = () => void call('bookmarks:list').then(setItems);
    window.addEventListener('focus', refresh);
    const timer = setInterval(refresh, 5000);
    return () => {
      window.removeEventListener('focus', refresh);
      clearInterval(timer);
    };
  }, []);
  const bar = items.filter((b) => b.parentId === 'bar').sort((a, b) => a.position - b.position);
  return (
    <div className="flex items-center gap-0.5 h-7 px-2 overflow-hidden no-drag">
      {bar.length === 0 ? <span className="text-[11px] text-muted px-1">Bookmarks you add to the bar appear here.</span> : null}
      {bar.map((b) =>
        b.type === 'folder' ? (
          <BookmarkFolder key={b.id} folder={b} all={items} />
        ) : (
          <button
            key={b.id}
            className="ae-btn !h-6 !px-2 text-[12px] max-w-[180px]"
            title={b.url ?? ''}
            onClick={(e) => (e.ctrlKey || e.metaKey ? void call('tab:create', { url: b.url as string, activate: false }) : void call('tab:navigate', null, b.url as string))}
            onAuxClick={(e) => e.button === 1 && void call('tab:create', { url: b.url as string, activate: false })}
          >
            {faviconFor(b.url) ? <img src={faviconFor(b.url) as string} width={13} height={13} alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} /> : null}
            <span className="truncate-1">{b.title || displayUrl(b.url ?? '')}</span>
          </button>
        ),
      )}
    </div>
  );
}

export function FindBar({ tab }: { tab: TabState }) {
  const [text, setText] = useState(() => useUi.getState().findText);
  const [matchCase, setMatchCase] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    // Opened from "search the text of open tabs": highlight the words straight away.
    const initial = useUi.getState().findText;
    if (initial) {
      useUi.getState().set({ findText: '' });
      void call('tab:find', tab.id, initial, { forward: true, findNext: false, matchCase: false });
    }
  }, [tab.id]);
  const close = () => {
    void call('tab:stopFind', tab.id);
    useUi.getState().set({ findOpen: false });
  };
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  useEffect(() => {
    const handler = (e: Event) => {
      const forward = (e as CustomEvent<boolean>).detail;
      if (text) void call('tab:find', tab.id, text, { forward, findNext: true, matchCase });
    };
    window.addEventListener('aether:find-next', handler);
    return () => window.removeEventListener('aether:find-next', handler);
  }, [text, matchCase, tab.id]);
  const find = (value: string, forward = true, findNext = false) => void call('tab:find', tab.id, value, { forward, findNext, matchCase });
  return (
    <div className="flex items-center gap-2 px-3 h-10 no-drag">
      <input
        ref={inputRef}
        className="ae-input !h-7 max-w-[320px]"
        placeholder="Find in page"
        aria-label="Find in page"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          find(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') find(text, !e.shiftKey, true);
          if (e.key === 'Escape') close();
        }}
      />
      <span className="text-xs text-muted tabular-nums min-w-[56px]">{tab.find ? `${tab.find.activeMatchOrdinal}/${tab.find.matches}` : text ? '0/0' : ''}</span>
      <button className="ae-icon-btn !w-7 !h-7" aria-label="Previous match" onClick={() => find(text, false, true)}>
        <ChevronUp size={15} />
      </button>
      <button className="ae-icon-btn !w-7 !h-7" aria-label="Next match" onClick={() => find(text, true, true)}>
        <ChevronDown size={15} />
      </button>
      <label className="flex items-center gap-1.5 text-xs text-muted">
        <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} /> Match case
      </label>
      <button className="ae-icon-btn !w-7 !h-7 ml-auto" aria-label="Close find bar" onClick={close}>
        <X size={15} />
      </button>
    </div>
  );
}

const PERMISSION_TEXT: Record<string, { label: string; icon: typeof Bell }> = {
  media: { label: 'use your camera and microphone', icon: Camera },
  geolocation: { label: 'know your location', icon: MapPin },
  notifications: { label: 'show notifications', icon: Bell },
  'display-capture': { label: 'share your screen', icon: MonitorUp },
  'clipboard-read': { label: 'see text and images in your clipboard', icon: Info },
  midi: { label: 'use MIDI devices', icon: Info },
  midiSysex: { label: 'get full control of MIDI devices', icon: Info },
  'idle-detection': { label: 'know when you are actively using this device', icon: Info },
  openExternal: { label: 'open an external application', icon: Info },
  hid: { label: 'connect to HID devices', icon: Info },
  serial: { label: 'connect to serial ports', icon: Info },
  usb: { label: 'connect to USB devices', icon: Info },
};

function promptText(prompt: PermissionPrompt): { label: string; icon: typeof Bell } {
  if (prompt.permission === 'media') {
    const wantsVideo = prompt.mediaTypes.includes('video');
    const wantsAudio = prompt.mediaTypes.includes('audio');
    if (wantsVideo && !wantsAudio) return { label: 'use your camera', icon: Camera };
    if (wantsAudio && !wantsVideo) return { label: 'use your microphone', icon: Mic };
  }
  return PERMISSION_TEXT[prompt.permission] ?? { label: `use "${prompt.permission}"`, icon: Info };
}

export function PermissionBar({ prompt }: { prompt: PermissionPrompt }) {
  const [remember, setRemember] = useState(true);
  const { label, icon: Icon } = promptText(prompt);
  const respond = (decision: 'allow' | 'deny') => {
    void call('permissions:respond', prompt.id, decision, remember);
    useUi.getState().set({ prompts: useUi.getState().prompts.filter((p) => p.id !== prompt.id) });
  };
  return (
    <div role="alertdialog" aria-label="Permission request" className="flex items-center gap-3 px-3 h-11 no-drag">
      <Icon size={16} className="text-[var(--ae-accent)]" />
      <span className="text-[13px] truncate-1">
        <b>{displayUrl(prompt.origin)}</b> wants to {label}
      </span>
      <label className="flex items-center gap-1.5 text-xs text-muted ml-auto">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember for this site
      </label>
      <button className="ae-btn subtle !h-7" onClick={() => respond('deny')}>
        Block
      </button>
      <button className="ae-btn primary !h-7" onClick={() => respond('allow')}>
        Allow
      </button>
    </div>
  );
}

const NOTICE_ICON = { info: Info, success: CheckCircle2, warning: AlertTriangle, error: XCircle } as const;

export function Notices() {
  const notices = useUi((s) => s.notices);
  if (!notices.length) return null;
  return (
    <div className="flex items-center gap-2 no-drag" aria-live="polite">
      {notices.map((n) => {
        const Icon = NOTICE_ICON[n.kind];
        return (
          <div key={n.id} className="flex items-center gap-1.5 text-[12px] px-2.5 h-7 rounded-full glass max-w-[360px]" title={n.message}>
            <Icon size={13} style={{ color: n.kind === 'error' ? 'var(--ae-danger)' : n.kind === 'warning' ? 'var(--ae-warning)' : n.kind === 'success' ? 'var(--ae-success)' : 'var(--ae-accent)' }} />
            <span className="truncate-1">{n.message}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Reminds the user how to get the interface back in modes that hide it. */
export function ExitHint({ mode }: { mode: string }) {
  const settings = useCore((s) => s.settings);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), 3500);
    return () => clearTimeout(timer);
  }, [mode]);
  if (!settings || !visible || !settings.fullscreen.showExitHint) return null;
  const keys = effectiveKeybindings(settings, platform);
  return (
    <div className="flex items-center justify-center gap-3 h-8 text-[12px] text-muted no-drag">
      <span>
        Press <span className="ae-kbd">Esc</span> twice or <span className="ae-kbd">{formatAccelerator(keys['fullscreen.exit'], platform)}</span> to restore the interface
      </span>
      {keys['ui.reveal'] ? (
        <span>
          · <span className="ae-kbd">{formatAccelerator(keys['ui.reveal'], platform)}</span> shows it temporarily
        </span>
      ) : null}
    </div>
  );
}
