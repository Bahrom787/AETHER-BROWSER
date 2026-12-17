/**
 * The floating extensions panel (aether://extpanel). It is shown in its own native view over
 * the page, so it works in every interface mode, including Immersive and Pure, without leaving
 * full screen. An extension's popup or options page opens inside it as a second native view,
 * placed over the box measured here.
 */
import { ArrowLeft, FolderOpen, Puzzle, Settings2, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ExtensionInfo, ExtensionPage } from '@shared/types';
import { call, on } from '@common/api';
import { startCoreSync, useCore } from '@common/store';
import { applyAppearance } from '@common/theme';
import { errorText } from '../Shell';

interface OpenPage {
  id: string;
  name: string;
  page: ExtensionPage;
}

/** Sends the place of the extension page inside the panel while one is open. */
function PageSlot() {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let last = '';
    const send = () => {
      const r = el.getBoundingClientRect();
      const rect = { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) };
      const key = JSON.stringify(rect);
      if (key === last) return;
      last = key;
      void call('ext:pageBounds', rect);
    };
    send();
    const observer = new ResizeObserver(send);
    observer.observe(el);
    window.addEventListener('resize', send);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', send);
    };
  }, []);
  return <div ref={ref} data-testid="extension-page-slot" className="flex-1 min-h-0 m-2 mt-0 rounded-[10px] bg-white/5" />;
}

export default function ExtPanel() {
  const settings = useCore((s) => s.settings);
  const systemDark = useCore((s) => s.systemDark);
  const [list, setList] = useState<ExtensionInfo[] | null>(null);
  const [open, setOpen] = useState<OpenPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Turned-off and failed extensions stay on the Extensions page; the panel shows the running ones.
  const reload = () => void call('ext:list').then((all) => setList(all.filter((x) => x.enabled && x.id && !x.error)), (e: unknown) => setError(errorText(e)));

  useEffect(() => {
    document.title = 'Extensions';
    startCoreSync();
    reload();
    const off = on('ext:pageClosed', () => setOpen(null));
    // A pinned toolbar button asked for an extension's popup.
    const openRequested = async (req: { id: string; page: ExtensionPage } | null) => {
      if (!req) return;
      const all = await call('ext:list');
      const x = all.find((e) => e.id === req.id);
      if (!x) return;
      setError(null);
      try {
        await call('ext:openPage', x.id, req.page);
        setOpen({ id: x.id, name: x.name, page: req.page });
      } catch (e) {
        setError(errorText(e));
      }
    };
    const offOpen = on('ext:open', (req) => void call('ext:takePending').then(() => openRequested(req)));
    void call('ext:takePending').then(openRequested);
    // The list may change on the Extensions page while the panel is hidden.
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      off();
      offOpen();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  useEffect(() => {
    if (settings) applyAppearance(settings, systemDark, null);
  }, [settings, systemDark]);

  const openPage = async (x: ExtensionInfo, page: ExtensionPage) => {
    setError(null);
    try {
      await call('ext:openPage', x.id, page);
      setOpen({ id: x.id, name: x.name, page });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const back = () => {
    setOpen(null);
    void call('ext:closePage');
  };

  const load = async () => {
    setError(null);
    try {
      await call('ext:load');
      reload();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="h-full p-0">
      <div className="glass-solid h-full flex flex-col rounded-[14px] overflow-hidden" data-testid="extensions-panel">
        <header className="flex items-center gap-2 px-3 h-11 shrink-0 border-b border-ae-border">
          {open ? (
            <button className="ae-icon-btn" aria-label="Back to extensions" onClick={back}>
              <ArrowLeft />
            </button>
          ) : (
            <Puzzle size={16} className="text-[var(--ae-accent)] ml-1" />
          )}
          <div className="flex-1 min-w-0 text-sm font-medium truncate-1">
            {open ? `${open.name}${open.page === 'options' ? ' · Options' : ''}` : 'Extensions'}
          </div>
          <button className="ae-icon-btn" aria-label="Close extensions panel" onClick={() => void call('ext:closePanel')}>
            <X />
          </button>
        </header>
        {error ? <div className="px-3 py-2 text-xs text-[var(--ae-danger)]">{error}</div> : null}
        {open ? (
          <PageSlot />
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto p-2">
            {list && list.length === 0 ? (
              <div className="flex flex-col items-center text-center gap-3 px-4 py-10 text-sm text-muted">
                <Puzzle size={26} />
                <div>No extensions loaded.</div>
                <button className="ae-btn primary" onClick={() => void load()}>
                  <FolderOpen size={14} /> Load unpacked…
                </button>
              </div>
            ) : null}
            {(list ?? []).map((x) => (
              <div key={x.id} className="flex items-center gap-3 px-2 py-2 rounded-[var(--ae-radius-sm)] hover:bg-white/5" data-testid="extension-row">
                {x.icon ? <img src={x.icon} alt="" width={24} height={24} className="shrink-0 rounded" /> : <Puzzle size={22} className="shrink-0 text-muted" />}
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate-1">{x.name}</div>
                  <div className="text-xs text-muted truncate-1">{x.description || `Version ${x.version}`}</div>
                </div>
                {x.popup ? (
                  <button className="ae-btn" onClick={() => void openPage(x, 'popup')} aria-label={`Open ${x.name}`}>
                    Open
                  </button>
                ) : null}
                {x.options ? (
                  <button className="ae-icon-btn" onClick={() => void openPage(x, 'options')} aria-label={`${x.name} options`}>
                    <Settings2 />
                  </button>
                ) : null}
              </div>
            ))}
            {list && list.length > 0 ? (
              <p className="px-2 pt-3 text-xs text-muted leading-relaxed">
                The page underneath keeps running. Clicking here moves the keyboard to the panel, just like clicking any other window.
              </p>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
