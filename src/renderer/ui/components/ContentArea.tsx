/**
 * The page area. Web pages are native WebContentsViews owned by the main process; this
 * component lays out placeholders, measures them and sends the rectangles to the main
 * process, which moves the views on top. It also draws the split view panes and resizers.
 */
import { AlertTriangle, Columns2, Grid2x2, Maximize, Minimize, Moon, Rows2, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { SplitLayout, TabState, ViewPlacement } from '@shared/types';
import { displayUrl } from '@shared/url';
import { call } from '@common/api';
import { Favicon } from '@common/ui';
import { useCore } from '@common/store';
import { activeTabOf, splitOf, useSnapshot } from '../hooks';
import { useUi } from '../store';

function Placeholder({ tab }: { tab: TabState }) {
  if (tab.crashed) {
    return (
      <div className="absolute inset-0 grid place-items-center text-center p-6">
        <div className="flex flex-col items-center gap-3">
          <AlertTriangle size={34} className="text-[var(--ae-warning)]" />
          <div className="text-[15px] font-semibold">This page stopped working</div>
          <div className="text-xs text-muted max-w-sm">The page's process ended unexpectedly. Other tabs are not affected.</div>
          <button className="ae-btn primary" onClick={() => void call('tab:reload', tab.id, false)}>
            Reload page
          </button>
        </div>
      </div>
    );
  }
  if (tab.sleeping) {
    return (
      <div className="absolute inset-0 grid place-items-center text-muted">
        <div className="flex flex-col items-center gap-2 text-xs">
          <Moon size={22} />
          Waking up {displayUrl(tab.url)}…
        </div>
      </div>
    );
  }
  return null;
}

function paneStyles(split: SplitLayout, maximized: string | null): Map<string, CSSProperties> {
  const styles = new Map<string, CSSProperties>();
  const gap = 6;
  if (maximized) {
    for (const id of split.tabIds) styles.set(id, id === maximized ? { left: 0, top: 0, right: 0, bottom: 0 } : { display: 'none' });
    return styles;
  }
  if (split.mode === 'grid') {
    const [col = 0.5, row = 0.5] = split.sizes;
    const cells = [
      { l: 0, t: 0, r: col, b: row },
      { l: col, t: 0, r: 1, b: row },
      { l: 0, t: row, r: col, b: 1 },
      { l: col, t: row, r: 1, b: 1 },
    ];
    split.tabIds.forEach((id, i) => {
      const c = cells[i];
      if (!c) return;
      styles.set(id, {
        left: `calc(${c.l * 100}% + ${c.l > 0 ? gap / 2 : 0}px)`,
        top: `calc(${c.t * 100}% + ${c.t > 0 ? gap / 2 : 0}px)`,
        right: `calc(${(1 - c.r) * 100}% + ${c.r < 1 ? gap / 2 : 0}px)`,
        bottom: `calc(${(1 - c.b) * 100}% + ${c.b < 1 ? gap / 2 : 0}px)`,
      });
    });
    return styles;
  }
  let offset = 0;
  split.tabIds.forEach((id, i) => {
    const size = split.sizes[i] ?? 1 / split.tabIds.length;
    const start = offset;
    const end = offset + size;
    offset = end;
    const first = i === 0;
    const last = i === split.tabIds.length - 1;
    if (split.mode === 'horizontal') {
      styles.set(id, { top: 0, bottom: 0, left: `calc(${start * 100}% + ${first ? 0 : gap / 2}px)`, right: `calc(${(1 - end) * 100}% + ${last ? 0 : gap / 2}px)` });
    } else {
      styles.set(id, { left: 0, right: 0, top: `calc(${start * 100}% + ${first ? 0 : gap / 2}px)`, bottom: `calc(${(1 - end) * 100}% + ${last ? 0 : gap / 2}px)` });
    }
  });
  return styles;
}

function Resizers({ split, container }: { split: SplitLayout; container: React.RefObject<HTMLDivElement | null> }) {
  const startDrag = (index: number, axis: 'x' | 'y') => (e: React.PointerEvent) => {
    e.preventDefault();
    const el = container.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const pos = axis === 'x' ? (ev.clientX - rect.left) / rect.width : (ev.clientY - rect.top) / rect.height;
      const sizes = [...split.sizes];
      if (split.mode === 'grid') {
        sizes[index] = Math.min(0.85, Math.max(0.15, pos));
      } else {
        const before = sizes.slice(0, index).reduce((a, b) => a + b, 0);
        const pair = (sizes[index] ?? 0) + (sizes[index + 1] ?? 0);
        const left = Math.min(pair - 0.1, Math.max(0.1, pos - before));
        sizes[index] = left;
        sizes[index + 1] = pair - left;
      }
      void call('split:update', split.id, { sizes });
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
  };
  const bar = 'absolute z-10 rounded-full hover:bg-[var(--ae-accent)] transition-colors';
  if (split.mode === 'grid') {
    const [col = 0.5, row = 0.5] = split.sizes;
    return (
      <>
        <div role="separator" aria-orientation="vertical" className={`${bar} cursor-col-resize`} style={{ top: 0, bottom: 0, width: 6, left: `calc(${col * 100}% - 3px)` }} onPointerDown={startDrag(0, 'x')} />
        <div role="separator" aria-orientation="horizontal" className={`${bar} cursor-row-resize`} style={{ left: 0, right: 0, height: 6, top: `calc(${row * 100}% - 3px)` }} onPointerDown={startDrag(1, 'y')} />
      </>
    );
  }
  let offset = 0;
  return (
    <>
      {split.tabIds.slice(0, -1).map((id, i) => {
        offset += split.sizes[i] ?? 0;
        const style: CSSProperties =
          split.mode === 'horizontal'
            ? { top: 0, bottom: 0, width: 6, left: `calc(${offset * 100}% - 3px)` }
            : { left: 0, right: 0, height: 6, top: `calc(${offset * 100}% - 3px)` };
        return (
          <div
            key={id}
            role="separator"
            className={`${bar} ${split.mode === 'horizontal' ? 'cursor-col-resize' : 'cursor-row-resize'}`}
            style={style}
            onPointerDown={startDrag(i, split.mode === 'horizontal' ? 'x' : 'y')}
          />
        );
      })}
    </>
  );
}

export function SplitBar({ split }: { split: SplitLayout }) {
  const maximized = useUi((s) => s.maximizedPane);
  const setMaximized = (id: string | null) => useUi.getState().set({ maximizedPane: id });
  const modes = [
    { mode: 'horizontal' as const, icon: Columns2, label: 'Side by side' },
    { mode: 'vertical' as const, icon: Rows2, label: 'Stacked' },
    { mode: 'grid' as const, icon: Grid2x2, label: 'Grid (4 panes)' },
  ];
  return (
    <div className="flex items-center gap-1 text-xs no-drag">
      {modes.map(({ mode, icon: Icon, label }) => (
        <button
          key={mode}
          className={`ae-icon-btn !w-7 !h-7 ${split.mode === mode ? 'active' : ''}`}
          title={label}
          aria-label={label}
          disabled={mode === 'grid' && split.tabIds.length < 4}
          onClick={() => void call('split:update', split.id, { mode })}
        >
          <Icon size={14} />
        </button>
      ))}
      <button className="ae-icon-btn !w-7 !h-7" title={maximized ? 'Show all panes' : 'Maximize focused pane'} aria-label="Maximize pane" onClick={() => setMaximized(maximized ? null : split.focusedTabId)}>
        {maximized ? <Minimize size={14} /> : <Maximize size={14} />}
      </button>
      <button className="ae-icon-btn !w-7 !h-7" title="Close split view" aria-label="Close split view" onClick={() => void call('split:remove', split.id)}>
        <X size={14} />
      </button>
    </div>
  );
}

export function ContentArea({ fullBleed }: { fullBleed: boolean }) {
  const snapshot = useSnapshot();
  const settings = useCore((s) => s.settings);
  const overlayImage = useUi((s) => s.overlayImage);
  const overlays = useUi((s) => s.overlays);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const paneRefs = useRef(new Map<string, HTMLDivElement>());
  const maximized = useUi((s) => s.maximizedPane);
  const active = activeTabOf(snapshot);
  const split = splitOf(snapshot, active?.id);
  const visible = split ? split.tabIds : active ? [active.id] : [];
  const radius = fullBleed ? 0 : (settings?.appearance.pageCornerRadius ?? 10);

  useEffect(() => {
    if (maximized && !split?.tabIds.includes(maximized)) useUi.getState().set({ maximizedPane: null });
  }, [maximized, split]);

  const sendLayout = useCallback(() => {
    const placements: ViewPlacement[] = [];
    for (const id of visible) {
      const el = paneRefs.current.get(id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      placements.push({ tabId: id, radius, bounds: { x: r.left, y: r.top, width: r.width, height: r.height } });
    }
    void call('views:layout', placements);
  }, [visible.join(','), radius, split, maximized]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    sendLayout();
  });

  useEffect(() => {
    const observer = new ResizeObserver(() => sendLayout());
    if (containerRef.current) observer.observe(containerRef.current);
    for (const el of paneRefs.current.values()) observer.observe(el);
    window.addEventListener('resize', sendLayout);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', sendLayout);
    };
  }, [sendLayout]);

  if (!snapshot) return <div className="flex-1" />;
  const styles = split ? paneStyles(split, maximized) : null;

  return (
    <div ref={containerRef} className="relative flex-1 min-w-0 min-h-0">
      {visible.map((id) => {
        const tab = snapshot.tabs.find((t) => t.id === id);
        if (!tab) return null;
        const focused = split ? split.focusedTabId === id : true;
        return (
          <div
            key={id}
            ref={(el) => {
              if (el) paneRefs.current.set(id, el);
              else paneRefs.current.delete(id);
            }}
            onMouseDown={() => split && split.focusedTabId !== id && void call('split:update', split.id, { focusedTabId: id })}
            className="absolute overflow-hidden"
            style={{
              ...(styles?.get(id) ?? { inset: 0 }),
              borderRadius: radius,
              background: overlays > 0 && overlayImage && !split ? `center / 100% 100% no-repeat url("${overlayImage}")` : 'var(--ae-surface-solid)',
              boxShadow: split && focused && !maximized ? '0 0 0 2px var(--ae-accent)' : fullBleed ? undefined : '0 0 0 1px var(--ae-border)',
            }}
          >
            <Placeholder tab={tab} />
            {split && overlays > 0 ? (
              <div className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-muted">
                <Favicon url={tab.favicon} /> {tab.title}
              </div>
            ) : null}
          </div>
        );
      })}
      {split && !maximized ? <Resizers split={split} container={containerRef} /> : null}
    </div>
  );
}
