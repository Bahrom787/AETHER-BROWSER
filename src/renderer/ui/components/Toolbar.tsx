/**
 * Navigation toolbar. Which buttons appear, and in what order, is set in Aether Studio.
 */
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Music,
  Puzzle,
  Bot,
  Columns2,
  Command,
  Download,
  Home,
  Maximize2,
  MoreHorizontal,
  RotateCw,
  Star,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { ToolbarItem } from '@shared/settings';
import type { ExtensionInfo, TabState } from '@shared/types';
import { call } from '@common/api';
import { useCore } from '@common/store';
import { useSnapshot } from '../hooks';
import { useUi } from '../store';
import { Omnibox } from './Omnibox';

function useBookmarked(tab: TabState | null): [boolean, () => void] {
  const [bookmarked, setBookmarked] = useState(false);
  const url = tab?.url ?? '';
  useEffect(() => {
    if (!url || url.startsWith('aether://')) {
      setBookmarked(false);
      return;
    }
    let live = true;
    void call('bookmarks:findByUrl', url).then((b) => live && setBookmarked(Boolean(b)));
    return () => {
      live = false;
    };
  }, [url]);
  return [
    bookmarked,
    () => {
      if (!tab || url.startsWith('aether://')) return;
      void call('bookmarks:toggle', url, tab.title).then(setBookmarked);
    },
  ];
}

/** Toolbar buttons of extensions pinned on the Extensions page; each opens its popup in the panel. */
function usePinnedExtensions(): ExtensionInfo[] {
  const pinned = useCore((s) => s.settings?.extensions.pinned);
  const disabled = useCore((s) => s.settings?.extensions.disabled);
  const key = `${(pinned ?? []).join('\n')}|${(disabled ?? []).join('\n')}`;
  const [list, setList] = useState<ExtensionInfo[]>([]);
  useEffect(() => {
    if (!key || key === '|') {
      setList([]);
      return;
    }
    let live = true;
    void call('ext:list').then((all) => live && setList(all.filter((x) => x.pinned && x.enabled && x.id && x.popup)));
    return () => {
      live = false;
    };
  }, [key]);
  return list;
}

export function Toolbar({ tab, compact }: { tab: TabState | null; compact: boolean }) {
  const settings = useCore((s) => s.settings);
  const snapshot = useSnapshot();
  const ui = useUi();
  const [bookmarked, toggleBookmark] = useBookmarked(tab);
  const pinnedExtensions = usePinnedExtensions();
  if (!settings) return null;
  const items = settings.appearance.toolbarItems;
  const activeDownloads = ui.downloads.filter((d) => d.status === 'progressing').length;
  const inSplit = Boolean(tab && snapshot?.splits.some((s) => s.tabIds.includes(tab.id)));

  const button = (key: string, label: string, icon: ReactNode, onClick: () => void, opts: { disabled?: boolean; active?: boolean; badge?: number } = {}) => (
    <button
      key={key}
      className={`ae-icon-btn no-drag relative ${opts.active ? 'active' : ''}`}
      aria-label={label}
      title={label}
      disabled={opts.disabled}
      onClick={onClick}
      style={compact ? { width: 26, height: 26 } : undefined}
    >
      {icon}
      {opts.badge ? <span className="absolute -top-0.5 -right-0.5 min-w-3.5 h-3.5 rounded-full bg-[var(--ae-accent)] text-[9px] text-[var(--ae-accent-text)] grid place-items-center">{opts.badge}</span> : null}
    </button>
  );

  const pinned = () =>
    pinnedExtensions.map((x) =>
      button(
        `ext-${x.id}`,
        x.name,
        x.icon ? <img src={x.icon} alt="" width={18} height={18} className="rounded-sm" /> : <Puzzle />,
        () => {
          ui.set({ extensionsOpen: true, paletteOpen: false });
          void call('ext:requestPage', x.id, 'popup');
        },
      ),
    );

  const render = (item: ToolbarItem) => {
    switch (item) {
      case 'back':
        return button('back', 'Back', <ArrowLeft />, () => tab && void call('tab:back', tab.id), { disabled: !tab?.canGoBack });
      case 'forward':
        return button('forward', 'Forward', <ArrowRight />, () => tab && void call('tab:forward', tab.id), { disabled: !tab?.canGoForward });
      case 'reload':
        return tab?.loading
          ? button('reload', 'Stop', <X />, () => void call('tab:stop', tab.id))
          : button('reload', 'Reload', <RotateCw />, () => tab && void call('tab:reload', tab.id, false), { disabled: !tab });
      case 'home':
        return button('home', 'Home', <Home />, () => void call('tab:navigate', tab?.id ?? null, settings.startup.homepage || 'aether://newtab/'));
      case 'address':
        return settings.appearance.addressBarPosition === 'sidebar' ? null : <Omnibox key="address" tab={tab} compact={compact} />;
      case 'bookmark':
        return button('bookmark', bookmarked ? 'Remove bookmark' : 'Bookmark this page', <Star fill={bookmarked ? 'currentColor' : 'none'} />, toggleBookmark, {
          active: bookmarked,
          disabled: !tab || tab.url.startsWith('aether://'),
        });
      case 'reader': {
        const inReader = Boolean(tab?.url.startsWith('aether://reader/?'));
        return button('reader', inReader ? 'Leave reader mode' : 'Reader mode', <BookOpen />, () => void call('command:run', 'reader.toggle'), {
          active: inReader,
          disabled: !tab || (!inReader && !/^https?:/.test(tab.url)),
        });
      }
      case 'media': {
        const playing = snapshot?.tabs.filter((t) => t.mediaPlaying || t.audible).length ?? 0;
        const hasMedia = Boolean(snapshot?.tabs.some((t) => t.mediaAt !== null && !t.sleeping));
        if (!hasMedia && ui.sidePanel !== 'media') return null;
        return button('media', 'Media Center', <Music />, () => ui.togglePanel('media'), { active: ui.sidePanel === 'media', badge: playing });
      }
      case 'downloads':
        return button('downloads', 'Downloads', <Download />, () => ui.togglePanel('downloads'), { active: ui.sidePanel === 'downloads', badge: activeDownloads });
      case 'split':
        return button('split', inSplit ? 'Split view settings' : 'Split view', <Columns2 />, () => window.dispatchEvent(new CustomEvent('aether:split-toggle')), { active: inSplit });
      case 'ai':
        return button('ai', 'AI assistant', <Bot />, () => ui.togglePanel('ai'), { active: ui.sidePanel === 'ai' });
      case 'devmode':
        return button('devmode', 'Dev Studio', <Wrench />, () => ui.togglePanel('devmode'), { active: ui.sidePanel === 'devmode' });
      case 'extensions':
        return button('extensions', 'Extensions', <Puzzle />, () => ui.set({ extensionsOpen: !ui.extensionsOpen, paletteOpen: false }), { active: ui.extensionsOpen });
      case 'mode':
        return button('mode', 'Interface mode', <Maximize2 />, () => ui.set({ paletteOpen: true, paletteQuery: 'mode ' }));
      case 'palette':
        return button('palette', 'Command palette', <Command />, () => ui.set({ paletteOpen: true, paletteQuery: '' }));
      case 'menu':
        return button('menu', 'Menu', <MoreHorizontal />, () => {
          const el = document.activeElement as HTMLElement | null;
          el?.blur();
          const rect = document.querySelector('[data-menu-anchor]')?.getBoundingClientRect();
          void call('window:showAppMenu', rect ? rect.left : window.innerWidth - 220, rect ? rect.bottom + 4 : 48);
        });
    }
  };

  return (
    <div className="flex items-center gap-1 flex-1 min-w-0" data-menu-anchor-parent>
      {items.map((item) =>
        item === 'menu' ? (
          <span key="menu-wrap" className="flex items-center gap-1">
            {pinned()}
            <span data-menu-anchor>{render(item)}</span>
          </span>
        ) : (
          render(item)
        ),
      )}
      {pinnedExtensions.length > 0 && !items.includes('menu') ? pinned() : null}
    </div>
  );
}
