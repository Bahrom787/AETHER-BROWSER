/**
 * The browser window. Everything here is laid out around the page views, which are native
 * WebContentsViews placed by the main process into the rectangles ContentArea measures.
 *
 * Layout pieces are chosen from the user's appearance settings (tab layout, address bar
 * position, window controls) and the current interface mode (standard, compact, immersive,
 * pure, custom), and hidden panels slide back in when revealed.
 */
import { useCallback, useEffect, useMemo, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { chromeVisibility, type FullscreenPreset } from '@shared/fullscreen';
import type { BrowserSnapshot } from '@shared/types';
import { call, isMac, on } from '@common/api';
import { useCore } from '@common/store';
import { applyAppearance, motionDuration, resolveTheme } from '@common/theme';
import { LiquidBackground } from '@common/LiquidBackground';
import { LiquidFilterDefs } from '@common/LiquidLogo';
import { activeTabOf, splitOf, targetTabOf, useSnapshot } from './hooks';
import { pushOverlay, useUi } from './store';
import { AiPanel } from './components/AiPanel';
import { BookmarksBar, ExitHint, FindBar, Notices, PermissionBar } from './components/Bars';
import { CommandPalette } from './components/CommandPalette';
import { ContentArea, SplitBar } from './components/ContentArea';
import { DevPanel } from './components/DevPanel';
import { MediaPanel } from './components/MediaPanel';
import { DownloadsPanel } from './components/DownloadsPanel';
import { ExtensionsAnchor } from './components/ExtensionsAnchor';
import { Omnibox } from './components/Omnibox';
import { Sidebar, WorkspaceSwitcher } from './components/Sidebar';
import { TabList } from './components/Tabs';
import { Toolbar } from './components/Toolbar';
import { WindowControls } from './components/WindowControls';


/** Opens a split with the active tab and the most recently used other tab, or closes it. */
export async function toggleSplit(snapshot: BrowserSnapshot | null): Promise<void> {
  const active = activeTabOf(snapshot);
  if (!snapshot || !active) return;
  const existing = splitOf(snapshot, active.id);
  if (existing) {
    await call('split:remove', existing.id);
    return;
  }
  const candidates = snapshot.tabs
    .filter((t) => t.workspaceId === active.workspaceId && t.id !== active.id && !splitOf(snapshot, t.id))
    .sort((a, b) => b.lastActiveAt - a.lastActiveAt);
  const other = candidates[0]?.id ?? (await call('tab:create', { activate: false, afterTabId: active.id }));
  await call('split:create', [active.id, other], 'horizontal');
}

/** Drag handle on the left edge of the side panel. Page views are covered while dragging. */
function SidePanelResizer({ width }: { width: number }) {
  const start = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const release = pushOverlay();
    const x0 = e.clientX;
    let next = width;
    const aside = handle.parentElement;
    const move = (ev: PointerEvent) => {
      next = Math.round(Math.min(960, Math.max(300, width + (x0 - ev.clientX))));
      if (aside) aside.style.width = `${next}px`;
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      release();
      if (next !== width) void useCore.getState().updateSettings({ appearance: { sidePanelWidth: next } });
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };
  const nudge = (delta: number) => void useCore.getState().updateSettings({ appearance: { sidePanelWidth: Math.min(960, Math.max(300, width + delta)) } });
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panel"
      aria-valuenow={width}
      aria-valuemin={300}
      aria-valuemax={960}
      tabIndex={0}
      className="absolute left-0 top-2 bottom-2 w-1.5 -translate-x-1/2 cursor-col-resize z-10 rounded-full hover:bg-[var(--ae-accent-soft)] focus-visible:bg-[var(--ae-accent-soft)] outline-none"
      onPointerDown={start}
      onDoubleClick={() => void useCore.getState().updateSettings({ appearance: { sidePanelWidth: 360 } })}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') nudge(20);
        if (e.key === 'ArrowRight') nudge(-20);
      }}
    />
  );
}

function useCommands() {
  useEffect(() => {
    const revealIfHidden = () => {
      const s = useCore.getState().settings;
      if (s && s.fullscreen.mode !== 'standard' && s.fullscreen.mode !== 'compact') void call('ui:reveal', true);
    };
    const offCommand = on('command', ({ id }) => {
      const ui = useUi.getState();
      const core = useCore.getState();
      switch (id) {
        case 'address.focus':
          revealIfHidden();
          ui.set({ addressFocus: ui.addressFocus + 1, paletteOpen: false });
          break;
        case 'find.open':
          ui.set({ findOpen: true });
          window.dispatchEvent(new CustomEvent('aether:find-focus'));
          break;
        case 'find.next':
        case 'find.previous':
          if (!ui.findOpen) ui.set({ findOpen: true });
          else window.dispatchEvent(new CustomEvent('aether:find-next', { detail: id === 'find.next' }));
          break;
        case 'palette.open':
          ui.set({ paletteOpen: !ui.paletteOpen, paletteQuery: '' });
          break;
        case 'sidebar.toggle':
          if (core.settings) void core.updateSettings({ layout: { sidebarVisible: !core.settings.layout.sidebarVisible } });
          break;
        case 'ai.toggle':
          ui.togglePanel('ai');
          break;
        case 'devmode.toggle':
          ui.togglePanel('devmode');
          break;
        case 'media.panel':
          ui.togglePanel('media');
          break;
        case 'split.toggle':
          void toggleSplit(core.snapshot);
          break;
        case 'extensions.panel':
          ui.set({ extensionsOpen: !ui.extensionsOpen, paletteOpen: false });
          break;
        case 'fullscreen.exit':
          // Sent by the main process when the user asked to get the interface back.
          ui.set({ paletteOpen: false, maximizedPane: null });
          break;
        default:
          break;
      }
    });
    const onSplit = () => void toggleSplit(useCore.getState().snapshot);
    window.addEventListener('aether:split-toggle', onSplit);
    return () => {
      offCommand();
      window.removeEventListener('aether:split-toggle', onSplit);
    };
  }, []);
}

/** Slides a block of chrome in and out when panels are hidden in immersive modes. */
function Reveal({
  show,
  from,
  children,
  animation,
  className,
}: {
  show: boolean;
  from: 'top' | 'bottom' | 'left' | 'right';
  children: ReactNode;
  animation: string;
  className?: string;
}) {
  const settings = useCore((s) => s.settings);
  const duration = animation === 'none' ? 0 : motionDuration(settings, 0.2);
  const offset = { top: { y: -16 }, bottom: { y: 16 }, left: { x: -16 }, right: { x: 16 } }[from];
  const hidden = animation === 'fade' ? { opacity: 0 } : animation === 'scale' ? { opacity: 0, scale: 0.97 } : { opacity: 0, ...offset };
  return (
    <AnimatePresence initial={false}>
      {show ? (
        <motion.div initial={hidden} animate={{ opacity: 1, x: 0, y: 0, scale: 1 }} exit={hidden} transition={{ duration }} className={className}>
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export function App() {
  const settings = useCore((s) => s.settings);
  const systemDark = useCore((s) => s.systemDark);
  const snapshot = useSnapshot();
  const revealed = useUi((s) => s.revealed);
  const sidePanel = useUi((s) => s.sidePanel);
  const findOpen = useUi((s) => s.findOpen);
  const prompts = useUi((s) => s.prompts);
  const hideTimer = useRef<number | null>(null);
  useCommands();

  const workspace = snapshot?.workspaces.find((w) => w.id === snapshot.activeWorkspaceId) ?? null;
  const resolved = useMemo(() => (settings ? resolveTheme(settings, systemDark, workspace?.themeId) : null), [settings, systemDark, workspace?.themeId]);

  useEffect(() => {
    if (settings) applyAppearance(settings, systemDark, workspace?.themeId);
  }, [settings, systemDark, workspace?.themeId]);

  const active = activeTabOf(snapshot);
  const target = targetTabOf(snapshot);
  const split = splitOf(snapshot, active?.id);
  const visibleTabs = split ? split.tabIds : active ? [active.id] : [];
  const htmlFullscreen = Boolean(snapshot?.tabs.some((t) => visibleTabs.includes(t.id) && t.htmlFullscreen));
  const windowFullscreen = snapshot?.window.isFullScreen ?? false;

  const layout = useMemo(() => {
    if (!settings) return null;
    const a = settings.appearance;
    const fs = settings.fullscreen;
    const verticalLayout = a.tabLayout === 'left' || a.tabLayout === 'right' || a.tabLayout === 'icons';
    const preset = (fs.presets.find((p) => p.id === fs.activePresetId) ?? fs.presets[0] ?? null) as FullscreenPreset | null;
    const vis = chromeVisibility(
      fs.mode,
      { sidebarVisible: settings.layout.sidebarVisible, bookmarksBarVisible: settings.layout.bookmarksBarVisible, verticalTabs: verticalLayout && settings.layout.sidebarVisible },
      preset,
      revealed,
    );
    const animation = fs.mode === 'custom' ? (preset?.animation ?? fs.animation) : fs.animation;
    return { a, fs, verticalLayout, vis, animation };
  }, [settings, revealed]);

  const chromeShown = Boolean(layout && !htmlFullscreen && (layout.vis.tabs || layout.vis.addressBar || layout.vis.sidebar));
  const nativeControls = settings?.appearance.windowControls === 'native';
  const dark = resolved?.scheme !== 'light';

  // Native traffic lights / caption buttons follow the visible chrome and the theme.
  useEffect(() => {
    if (!settings) return;
    void call('window:setChrome', nativeControls && chromeShown && !windowFullscreen, dark);
  }, [settings, nativeControls, chromeShown, windowFullscreen, dark]);

  const cancelHide = useCallback(() => {
    if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
    hideTimer.current = null;
  }, []);
  // Leaving the revealed chrome (onto the page) hides it again in auto-hide modes.
  const scheduleHide = useCallback(() => {
    if (!layout?.vis.autoHide || !revealed) return;
    cancelHide();
    hideTimer.current = window.setTimeout(() => {
      const ui = useUi.getState();
      if (ui.paletteOpen || ui.overlays > 0) return;
      void call('ui:reveal', false);
    }, 450);
  }, [layout?.vis.autoHide, revealed, cancelHide]);

  if (!settings || !snapshot || !layout || !resolved) {
    return <div className="h-full" style={{ background: 'var(--ae-base)' }} />;
  }

  const { a, fs, verticalLayout, vis, animation } = layout;
  const compact = vis.compact;
  const sidebarSide: 'left' | 'right' = a.tabLayout === 'right' ? 'right' : a.tabLayout === 'left' ? 'left' : settings.layout.sidebarSide;
  const showSidebar = !htmlFullscreen && verticalLayout && vis.sidebar;
  const showTabStrip = !htmlFullscreen && !verticalLayout && vis.tabs;
  const showToolbar = !htmlFullscreen && vis.addressBar;
  const showBookmarks = !htmlFullscreen && vis.bookmarksBar;
  const toolbarAtBottom = a.addressBarPosition === 'bottom';
  const addressInSidebar = a.addressBarPosition === 'sidebar' && showSidebar;
  const fullBleed = htmlFullscreen || ((fs.mode === 'pure' || fs.mode === 'immersive') && !chromeShown);
  const floating = vis.floating && !htmlFullscreen;
  const panelStyle: CSSProperties = { opacity: vis.opacity };

  // Room for native window buttons in the top row.
  const controlsVisible = nativeControls && chromeShown && !windowFullscreen;
  const topPad: CSSProperties = {
    paddingLeft: controlsVisible && isMac ? 78 : undefined,
    paddingRight: controlsVisible && !isMac ? 'calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, calc(100vw - 140px)))' : undefined,
  };
  const customControls = !nativeControls && chromeShown && !windowFullscreen ? <WindowControls /> : null;

  const toolbar = (
    <div className="flex items-center gap-1 min-w-0 flex-1 drag" style={{ height: compact ? 34 : a.toolbarHeight }}>
      {a.addressBarPosition === 'sidebar' && !showSidebar ? (
        <>
          <Toolbar tab={target} compact={compact} />
          <Omnibox tab={target} compact={compact} />
        </>
      ) : (
        <Toolbar tab={target} compact={compact} />
      )}
    </div>
  );
  const tabStrip = (
    <div className="flex items-center gap-2 min-w-0 flex-1 drag" style={{ height: compact ? 30 : a.tabHeight + 6 }}>
      <TabList shape="horizontal" />
      <div className="no-drag pr-1">
        <WorkspaceSwitcher vertical={false} />
      </div>
    </div>
  );

  // Top chrome rows, in order. The first row hosts the window buttons.
  const topRows: { key: string; node: ReactNode }[] = [];
  if (showTabStrip && (a.tabLayout === 'top' || a.tabLayout === 'floating')) topRows.push({ key: 'tabs', node: tabStrip });
  if (showToolbar && !toolbarAtBottom) topRows.push({ key: 'toolbar', node: toolbar });
  const bottomRows: { key: string; node: ReactNode }[] = [];
  if (showToolbar && toolbarAtBottom) bottomRows.push({ key: 'toolbar', node: toolbar });
  if (showTabStrip && a.tabLayout === 'bottom') bottomRows.push({ key: 'tabs', node: tabStrip });

  const needsTitleRow = topRows.length === 0 && chromeShown && !windowFullscreen && (controlsVisible || customControls) && !(showSidebar && sidebarSide === 'left' && isMac);

  const chromeClass = floating ? 'glass liquid rim rounded-[var(--ae-radius)] mx-2 mt-2' : '';
  const sidebar = showSidebar ? (
    <Reveal show from={sidebarSide} animation={animation} className="flex h-full shrink-0">
      <aside
        className={`flex flex-col h-full shrink-0 ${floating ? 'glass liquid rim rounded-[var(--ae-radius)] my-2 ' + (sidebarSide === 'left' ? 'ml-2' : 'mr-2') : ''}`}
        style={{ width: a.tabLayout === 'icons' ? 56 : a.sidebarWidth, ...panelStyle }}
        onMouseEnter={cancelHide}
        onMouseLeave={scheduleHide}
      >
        {/* On macOS the traffic lights sit over the top of a left sidebar. */}
        <div className="drag shrink-0" style={{ height: controlsVisible && isMac && sidebarSide === 'left' && topRows.length === 0 ? 40 : 6 }} />
        {addressInSidebar ? (
          <div className="px-2 pb-2 no-drag">
            <Omnibox tab={target} compact />
          </div>
        ) : null}
        <div className="flex-1 min-h-0 px-1 pb-2">
          <Sidebar iconsOnly={a.tabLayout === 'icons'} />
        </div>
      </aside>
    </Reveal>
  ) : null;

  const promptsForView = prompts.filter((p) => p.tabId === null || visibleTabs.includes(p.tabId));

  return (
    <div
      className="relative h-full w-full overflow-hidden select-none"
      data-mode={fs.mode}
      onMouseLeave={scheduleHide}
      onMouseEnter={cancelHide}
    >
      <LiquidFilterDefs />
      <LiquidBackground
        type={a.background.type}
        value={a.background.value}
        dim={a.background.dim}
        colors={{ base: resolved.colors.base, g1: resolved.colors.gradient[0], g2: resolved.colors.gradient[1], g3: resolved.colors.gradient[2] }}
        paused={settings.performance.pauseBackgroundAnimations && !snapshot.window.isFocused}
        mediaUrl={(id) => `aether://media/${encodeURIComponent(id)}`}
      />
      <div className="relative flex flex-col h-full">
        {needsTitleRow ? (
          <div className="drag shrink-0 flex items-center justify-end h-9 px-2" style={topPad}>
            {customControls}
          </div>
        ) : null}
        <Reveal show={topRows.length > 0} from="top" animation={animation} className="shrink-0">
          <header className={`shrink-0 flex flex-col ${chromeClass}`} style={panelStyle} onMouseEnter={cancelHide}>
            {topRows.map((row, i) => (
              <div key={row.key} className="flex items-center gap-2 px-2 drag" style={i === 0 ? topPad : undefined}>
                {i === 0 && a.windowControls === 'left' ? customControls : null}
                {row.node}
                {i === 0 && a.windowControls === 'right' ? customControls : null}
              </div>
            ))}
            {showBookmarks && !toolbarAtBottom ? <BookmarksBar /> : null}
          </header>
        </Reveal>
        {!chromeShown && (fs.mode === 'immersive' || fs.mode === 'pure') && !htmlFullscreen ? <ExitHint mode={fs.mode} /> : null}
        <div className="flex flex-1 min-h-0">
          {sidebarSide === 'left' ? sidebar : null}
          <main className={`flex flex-col flex-1 min-w-0 ${fullBleed ? '' : 'px-2 pb-2'} ${fullBleed || topRows.length ? '' : 'pt-2'}`}>
            {split && !fullBleed ? (
              <div className="shrink-0 pb-1.5">
                <SplitBar split={split} />
              </div>
            ) : null}
            {promptsForView.length || (findOpen && target) ? (
              <div className="shrink-0 glass rounded-[var(--ae-radius-sm)] mb-1.5 overflow-hidden">
                {promptsForView.slice(0, 1).map((p) => (
                  <PermissionBar key={p.id} prompt={p} />
                ))}
                {findOpen && target ? <FindBar tab={target} /> : null}
              </div>
            ) : null}
            <div className="relative flex flex-1 min-h-0">
              <ContentArea fullBleed={fullBleed} />
              <ExtensionsAnchor hidden={htmlFullscreen} />
              <div className="absolute bottom-2 left-1/2 -translate-x-1/2 pointer-events-none">
                <Notices />
              </div>
            </div>
          </main>
          {sidePanel && !htmlFullscreen ? (
            <aside className="shrink-0 h-full py-2 pr-2 relative" style={{ width: a.sidePanelWidth }}>
              <SidePanelResizer width={a.sidePanelWidth} />
              <div className="glass-solid rim rounded-[var(--ae-radius)] h-full overflow-hidden">
                {sidePanel === 'ai' ? <AiPanel /> : sidePanel === 'devmode' ? <DevPanel /> : sidePanel === 'media' ? <MediaPanel /> : <DownloadsPanel />}
              </div>
            </aside>
          ) : null}
          {sidebarSide === 'right' ? sidebar : null}
        </div>
        <Reveal show={bottomRows.length > 0} from="bottom" animation={animation} className="shrink-0">
          <footer className={`shrink-0 flex flex-col ${floating ? 'glass liquid rim rounded-[var(--ae-radius)] mx-2 mb-2' : ''}`} style={panelStyle} onMouseEnter={cancelHide}>
            {showBookmarks && toolbarAtBottom ? <BookmarksBar /> : null}
            {bottomRows.map((row) => (
              <div key={row.key} className="flex items-center gap-2 px-2">
                {row.node}
              </div>
            ))}
          </footer>
        </Reveal>
      </div>
      <CommandPalette />
    </div>
  );
}
