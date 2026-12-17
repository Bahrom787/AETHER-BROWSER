/**
 * Address bar with search suggestions from open tabs, bookmarks and history.
 */
import { Bookmark, Clock, Globe, Lock, LockOpen, Search, AppWindow, ShieldAlert, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { SuggestionItem, TabState } from '@shared/types';
import { displayUrl, isInternalUrl } from '@shared/url';
import { call } from '@common/api';
import { useOverlay } from '../hooks';
import { useUi } from '../store';

const KIND_ICON = { history: Clock, bookmark: Bookmark, search: Search, url: Globe, tab: AppWindow } as const;

function SecurityBadge({ tab }: { tab: TabState | null }) {
  if (!tab) return <Search size={14} className="text-muted" />;
  switch (tab.security) {
    case 'secure':
      return <Lock size={13} className="text-muted" aria-label="Secure connection" />;
    case 'insecure':
      return (
        <span className="flex items-center gap-1 text-[11px] text-[var(--ae-warning)]" title="This site does not use HTTPS. Information you send may be visible to others.">
          <LockOpen size={13} /> Not secure
        </span>
      );
    case 'local':
      return (
        <span className="flex items-center gap-1 text-[11px] text-muted" title="A server on this computer. The connection is not encrypted, but it does not leave the machine.">
          <Globe size={13} /> Local
        </span>
      );
    case 'error':
      return <ShieldAlert size={14} className="text-[var(--ae-danger)]" aria-label="Connection problem" />;
    case 'internal':
      return <Sparkles size={13} className="text-[var(--ae-accent)]" aria-label="Aether page" />;
    default:
      return <Globe size={13} className="text-muted" />;
  }
}

export function Omnibox({ tab, compact }: { tab: TabState | null; compact: boolean }) {
  const [value, setValue] = useState('');
  const [editing, setEditing] = useState(false);
  const [items, setItems] = useState<SuggestionItem[]>([]);
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const focusToken = useUi((s) => s.addressFocus);
  const open = editing && items.length > 0;
  useOverlay(open);

  // On an error page, show the address that failed, so it can be corrected or retried.
  const shownUrl = tab
    ? tab.url.startsWith('aether://newtab')
      ? ''
      : tab.url.startsWith('aether://error') && tab.error?.url
        ? tab.error.url
        : tab.url
    : '';

  useEffect(() => {
    if (!editing) setValue(shownUrl);
  }, [shownUrl, editing]);

  useEffect(() => {
    if (focusToken === 0) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [focusToken]);

  useEffect(() => {
    if (!editing) return;
    const text = value.trim();
    if (!text || text === shownUrl) {
      setItems([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void call('omnibox:suggest', text).then((result) => {
        if (!cancelled) {
          setItems(result);
          setSelected(0);
        }
      });
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [value, editing, shownUrl]);

  const go = (item?: SuggestionItem) => {
    setEditing(false);
    setItems([]);
    inputRef.current?.blur();
    if (item?.kind === 'tab' && item.tabId) {
      void call('tab:activate', item.tabId);
      return;
    }
    const input = item ? item.url : value;
    if (!input.trim()) return;
    void call('tab:navigate', tab?.id ?? null, input);
  };

  return (
    <div className="relative flex-1 min-w-0 no-drag">
      <div
        className={`flex items-center gap-2 px-3 transition-colors ${editing ? 'bg-[var(--ae-raised)]' : 'hover:bg-[var(--ae-raised)]'}`}
        style={{ height: compact ? 28 : 32, borderRadius: 'var(--ae-radius-sm)', boxShadow: editing ? '0 0 0 2px var(--ae-accent-soft), inset 0 0 0 1px var(--ae-accent)' : 'inset 0 0 0 1px var(--ae-border)' }}
      >
        <SecurityBadge tab={editing ? null : tab} />
        <input
          ref={inputRef}
          className="flex-1 min-w-0 bg-transparent outline-none text-[13px]"
          placeholder="Search or enter address"
          aria-label="Address and search bar"
          spellCheck={false}
          value={editing ? value : tab && !isInternalUrl(tab.url) ? displayUrl(tab.url) : value}
          onFocus={(e) => {
            setEditing(true);
            setValue(shownUrl);
            requestAnimationFrame(() => e.target.select());
          }}
          onBlur={() => setTimeout(() => setEditing(false), 120)}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (e.altKey && value.trim()) {
                void call('tab:create', { url: value });
                setEditing(false);
                inputRef.current?.blur();
              } else go(items.length && selected > 0 ? items[selected] : undefined);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSelected((s) => Math.min(items.length - 1, s + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSelected((s) => Math.max(0, s - 1));
            } else if (e.key === 'Escape') {
              setValue(shownUrl);
              setItems([]);
              inputRef.current?.blur();
            }
          }}
        />
        {tab && tab.zoom !== 1 && !editing ? (
          <button className="text-[11px] text-muted px-1.5 rounded hover:bg-[var(--ae-raised)]" title="Reset zoom" onClick={() => void call('tab:zoom', tab.id, 'reset')}>
            {Math.round(tab.zoom * 100)}%
          </button>
        ) : null}
      </div>
      {open ? (
        <div role="listbox" className="absolute left-0 right-0 top-full mt-1.5 glass-solid rounded-[var(--ae-radius)] p-1.5 z-50 max-h-[420px] overflow-y-auto">
          {items.map((item, i) => {
            const Icon = KIND_ICON[item.kind];
            return (
              <div
                key={`${item.kind}-${item.url}-${i}`}
                role="option"
                aria-selected={i === selected}
                onMouseEnter={() => setSelected(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  go(item);
                }}
                className={`flex items-center gap-3 px-3 py-2 rounded-[var(--ae-radius-sm)] ${i === selected ? 'bg-[var(--ae-accent-soft)]' : ''}`}
              >
                <Icon size={15} className="text-muted flex-none" />
                <span className="truncate-1 text-[13px]">{item.kind === 'search' ? item.title : item.title || item.url}</span>
                <span className="truncate-1 text-[12px] text-muted ml-auto max-w-[45%]">
                  {item.kind === 'search' ? 'Search' : item.kind === 'tab' ? 'Switch to tab' : displayUrl(item.url)}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
