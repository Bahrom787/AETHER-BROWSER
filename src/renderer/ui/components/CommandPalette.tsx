/**
 * Command palette (Ctrl/Cmd+K): fuzzy search over commands, open tabs, workspaces, interface
 * modes, themes, bookmarks and history. Typing a URL or a search opens it directly.
 */
import { AppWindow, Bookmark, Command, Globe, History, Layers, Monitor, Palette, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { COMMANDS, formatAccelerator, type CommandId } from '@shared/commands';
import { UI_MODES, type UiMode } from '@shared/fullscreen';
import { fuzzyMatch } from '@shared/fuzzy';
import { effectiveKeybindings } from '@shared/settings';
import { BUILT_IN_THEMES } from '@shared/themes';
import type { BookmarkNode, HistoryEntry } from '@shared/types';
import { displayUrl } from '@shared/url';
import { call, platform } from '@common/api';
import { useCore } from '@common/store';
import { Favicon } from '@common/ui';
import { NamedIcon } from '@common/Icon';
import { useOverlay } from '../hooks';
import { useUi } from '../store';

interface PaletteItem {
  key: string;
  group: string;
  title: string;
  subtitle?: string;
  icon: ReactNode;
  shortcut?: string;
  score: number;
  run: () => void | Promise<void>;
}

function score(query: string, ...texts: string[]): number | null {
  if (!query) return 0;
  let best: number | null = null;
  for (const t of texts) {
    const m = fuzzyMatch(query, t);
    if (m && (best === null || m.score > best)) best = m.score;
  }
  return best;
}

export function CommandPalette() {
  const open = useUi((s) => s.paletteOpen);
  const initialQuery = useUi((s) => s.paletteQuery);
  const snapshot = useCore((s) => s.snapshot);
  const settings = useCore((s) => s.settings);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const [bookmarks, setBookmarks] = useState<BookmarkNode[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  useOverlay(open);

  const close = () => useUi.getState().set({ paletteOpen: false, paletteQuery: '' });

  useEffect(() => {
    if (!open) return;
    setQuery(initialQuery);
    setSelected(0);
    void call('bookmarks:list').then(setBookmarks);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open, initialQuery]);

  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setHistory([]);
      return;
    }
    const timer = setTimeout(() => void call('history:query', query.trim(), 8, 0).then(setHistory), 80);
    return () => clearTimeout(timer);
  }, [open, query]);

  const items = useMemo<PaletteItem[]>(() => {
    if (!snapshot || !settings) return [];
    const q = query.trim();
    // "mode ..." / "theme ..." / "tab ..." narrow the search to one group.
    const prefix = q.match(/^(mode|theme|tab|ws|workspace)\s+(.*)$/i);
    const scope = prefix?.[1]?.toLowerCase() ?? null;
    const text = prefix ? (prefix[2] ?? '') : q;
    const keys = effectiveKeybindings(settings, platform);
    const out: PaletteItem[] = [];
    const add = (item: Omit<PaletteItem, 'score'>, ...texts: string[]) => {
      const s = score(text, ...texts);
      if (s !== null) out.push({ ...item, score: s });
    };
    const inScope = (name: string) => scope === null || scope === name || (scope === 'ws' && name === 'workspace');

    if (inScope('tab')) {
      for (const tab of snapshot.tabs) {
        const ws = snapshot.workspaces.find((w) => w.id === tab.workspaceId);
        add(
          {
            key: `tab:${tab.id}`,
            group: 'Open tabs',
            title: tab.title || displayUrl(tab.url),
            subtitle: `${displayUrl(tab.url)}${ws && snapshot.workspaces.length > 1 ? ` · ${ws.name}` : ''}`,
            icon: <Favicon url={tab.favicon} />,
            run: async () => {
              if (tab.workspaceId !== snapshot.activeWorkspaceId) await call('workspace:activate', tab.workspaceId);
              await call('tab:activate', tab.id);
            },
          },
          tab.title,
          tab.url,
        );
      }
    }
    if (inScope('mode')) {
      for (const mode of UI_MODES) {
        add(
          {
            key: `mode:${mode.id}`,
            group: 'Interface mode',
            title: `${mode.title} mode`,
            subtitle: mode.description,
            icon: <Monitor size={16} />,
            shortcut: formatAccelerator(keys[`mode.${mode.id}` as CommandId] ?? null, platform),
            run: () => call('ui:setMode', mode.id as UiMode),
          },
          mode.title,
          'mode fullscreen',
        );
      }
      for (const preset of settings.fullscreen.presets) {
        add(
          {
            key: `preset:${preset.id}`,
            group: 'Interface mode',
            title: `Preset: ${preset.name}`,
            subtitle: 'Custom mode with this preset',
            icon: <Monitor size={16} />,
            run: () => call('ui:setMode', 'custom', preset.id),
          },
          preset.name,
          'preset custom',
        );
      }
    }
    if (inScope('workspace')) {
      for (const ws of snapshot.workspaces) {
        add(
          {
            key: `ws:${ws.id}`,
            group: 'Workspaces',
            title: ws.name,
            subtitle: ws.id === snapshot.activeWorkspaceId ? 'Current workspace' : 'Switch workspace',
            icon: <NamedIcon name={ws.icon} />,
            run: () => call('workspace:activate', ws.id),
          },
          ws.name,
          'workspace',
        );
      }
    }
    if (inScope('theme')) {
      const themes = [...BUILT_IN_THEMES, ...settings.appearance.customThemes];
      for (const theme of themes) {
        add(
          {
            key: `theme:${theme.id}`,
            group: 'Themes',
            title: theme.name,
            subtitle: theme.id === settings.appearance.themeId ? 'Current theme' : 'Apply theme',
            icon: <Palette size={16} />,
            run: () => useCore.getState().updateSettings({ appearance: { themeId: theme.id } }),
          },
          theme.name,
          'theme',
        );
      }
    }
    if (scope === null) {
      for (const c of COMMANDS) {
        add(
          {
            key: `cmd:${c.id}`,
            group: 'Commands',
            title: c.title,
            subtitle: c.category,
            icon: <Command size={16} />,
            shortcut: formatAccelerator(keys[c.id], platform),
            run: () => call('command:run', c.id),
          },
          c.title,
          c.category,
        );
      }
      for (const b of bookmarks) {
        if (b.type !== 'bookmark' || !b.url) continue;
        const url = b.url;
        add(
          {
            key: `bm:${b.id}`,
            group: 'Bookmarks',
            title: b.title || displayUrl(url),
            subtitle: displayUrl(url),
            icon: <Bookmark size={16} />,
            run: () => call('tab:navigate', null, url),
          },
          b.title,
          url,
        );
      }
      for (const h of history) {
        out.push({
          key: `h:${h.id}`,
          group: 'History',
          title: h.title || displayUrl(h.url),
          subtitle: displayUrl(h.url),
          icon: <History size={16} />,
          score: -1,
          run: () => call('tab:navigate', null, h.url),
        });
      }
    }
    // Rank by score inside each group, groups in a fixed order, and cap the list.
    const order = ['Open tabs', 'Commands', 'Interface mode', 'Workspaces', 'Themes', 'Bookmarks', 'History'];
    out.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || b.score - a.score);
    const perGroup = new Map<string, number>();
    const limited = out.filter((item) => {
      const n = (perGroup.get(item.group) ?? 0) + 1;
      perGroup.set(item.group, n);
      return n <= (text ? 8 : item.group === 'Commands' ? 12 : 6);
    });
    if (text && scope === null) {
      limited.unshift({
        key: 'go',
        group: 'Go',
        title: `Open "${text}"`,
        subtitle: 'Search or go to address',
        icon: /\.|:\/\//.test(text) ? <Globe size={16} /> : <Search size={16} />,
        score: 0,
        run: () => call('tab:create', { url: text, activate: true }).then(() => undefined),
      });
    }
    return limited;
  }, [snapshot, settings, query, bookmarks, history]);

  useEffect(() => setSelected(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  if (!open) return null;

  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    close();
    void item.run();
  };

  let lastGroup = '';
  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center pt-[12vh] no-drag" onMouseDown={close}>
      <div className="absolute inset-0 bg-black/30" />
      <motion.div
        role="dialog"
        aria-label="Command palette"
        initial={{ opacity: 0, y: -8, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.14 }}
        className="relative w-[min(640px,92vw)] glass-solid rim rounded-[calc(var(--ae-radius)+4px)] overflow-hidden"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-4 h-12 border-b border-[var(--ae-border)]">
          <Search size={17} className="text-muted" />
          <input
            ref={inputRef}
            className="flex-1 bg-transparent outline-none text-[15px]"
            placeholder="Search commands, tabs, themes, modes…  (try “mode”, “theme”, “tab”)"
            aria-label="Command palette search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') close();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelected((s) => Math.min(items.length - 1, s + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelected((s) => Math.max(0, s - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(items[selected]);
              }
            }}
          />
          <span className="ae-kbd">Esc</span>
        </div>
        <div ref={listRef} className="max-h-[55vh] overflow-y-auto p-1.5" role="listbox">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-muted">
              <Layers size={20} className="mx-auto mb-2 opacity-60" />
              Nothing matches “{query}”.
            </div>
          ) : null}
          {items.map((item, index) => {
            const header = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            return (
              <div key={item.key}>
                {header && header !== 'Go' ? <div className="px-3 pt-2 pb-1 text-[11px] uppercase tracking-wide text-muted">{header}</div> : null}
                <button
                  data-index={index}
                  role="option"
                  aria-selected={index === selected}
                  className={`w-full flex items-center gap-3 px-3 h-10 rounded-[var(--ae-radius-sm)] text-left ${index === selected ? 'bg-[var(--ae-accent-soft)]' : ''}`}
                  onMouseMove={() => setSelected(index)}
                  onClick={() => run(item)}
                >
                  <span className="w-5 flex justify-center text-muted">{item.icon ?? <AppWindow size={16} />}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block truncate-1 text-[13px]">{item.title}</span>
                    {item.subtitle ? <span className="block truncate-1 text-[11px] text-muted">{item.subtitle}</span> : null}
                  </span>
                  {item.shortcut ? <span className="ae-kbd">{item.shortcut}</span> : null}
                </button>
              </div>
            );
          })}
        </div>
      </motion.div>
    </div>
  );
}
