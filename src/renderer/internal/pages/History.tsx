import { History as HistoryIcon, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { HistoryEntry } from '@shared/types';
import { displayUrl } from '@shared/url';
import { call } from '@common/api';
import { Empty } from '@common/ui';
import { PageHeader } from '../Shell';

const PAGE = 100;

function dayLabel(ts: number): string {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

export default function History() {
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [more, setMore] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);

  const load = useCallback(async (q: string, offset: number) => {
    const rows = await call('history:query', q, PAGE, offset);
    setEntries((prev) => (offset === 0 ? rows : [...prev, ...rows]));
    setMore(rows.length === PAGE);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(query.trim(), 0), 120);
    return () => clearTimeout(timer);
  }, [query, load]);

  const clear = async (sinceMs: number | null) => {
    await call('history:clear', sinceMs);
    setClearOpen(false);
    void load(query.trim(), 0);
  };

  let lastDay = '';
  return (
    <div className="max-w-4xl mx-auto px-8 py-10">
      <PageHeader
        title="History"
        icon={<HistoryIcon size={26} />}
        actions={
          <div className="flex gap-2 relative">
            <input className="ae-input !w-72" placeholder="Search history" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} />
            <button className="ae-btn subtle" onClick={() => setClearOpen(!clearOpen)}>
              Clear browsing data
            </button>
            {clearOpen ? (
              <div className="absolute right-0 top-11 glass-solid rim rounded-[var(--ae-radius)] p-2 z-10 w-56 flex flex-col">
                {[
                  ['Last hour', 3_600_000],
                  ['Last 24 hours', 86_400_000],
                  ['Last 7 days', 7 * 86_400_000],
                  ['All time', null],
                ].map(([label, ms]) => (
                  <button key={label as string} className="ae-btn subtle !justify-start" onClick={() => void clear(ms === null ? null : Date.now() - (ms as number))}>
                    {label as string}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        }
      />
      <div className="glass rim ae-card p-2">
        {entries.length === 0 ? <Empty icon={<HistoryIcon size={24} />} title={query ? 'Nothing matches your search' : 'No history yet'} /> : null}
        {entries.map((e) => {
          const day = dayLabel(e.visitedAt);
          const header = day !== lastDay ? day : null;
          lastDay = day;
          return (
            <div key={e.id}>
              {header ? <div className="px-3 pt-4 pb-1 text-xs font-semibold uppercase tracking-wide text-muted">{header}</div> : null}
              <div className="group flex items-center gap-3 px-3 py-2 rounded-[var(--ae-radius-sm)] hover:bg-ae-raised">
                <span className="text-xs text-muted w-12 tabular-nums">{new Date(e.visitedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                <a className="flex-1 min-w-0" href={e.url} onClick={(ev) => {
                  ev.preventDefault();
                  if (ev.ctrlKey || ev.metaKey) void call('tab:create', { url: e.url, activate: false });
                  else void call('tab:navigate', null, e.url);
                }}>
                  <div className="text-sm truncate-1">{e.title || displayUrl(e.url)}</div>
                  <div className="text-xs text-muted truncate-1">{displayUrl(e.url)}</div>
                </a>
                <button className="ae-icon-btn opacity-0 group-hover:opacity-100" aria-label="Remove from history" onClick={() => void call('history:delete', e.id).then(() => setEntries((list) => list.filter((x) => x.id !== e.id)))}>
                  <Trash2 />
                </button>
              </div>
            </div>
          );
        })}
        {more ? (
          <button className="ae-btn subtle w-full mt-2" onClick={() => void load(query.trim(), entries.length)}>
            Show more
          </button>
        ) : null}
      </div>
    </div>
  );
}
