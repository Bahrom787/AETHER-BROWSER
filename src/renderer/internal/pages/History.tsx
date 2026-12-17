import { ChevronDown, ChevronRight, History as HistoryIcon, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { HistoryEntry } from '@shared/types';
import { displayUrl } from '@shared/url';
import { groupBySite, rangeBounds, dayLabel, type HistoryRange } from '@shared/history';
import { call } from '@common/api';
import { Empty } from '@common/ui';
import { PageHeader } from '../Shell';

const PAGE = 100;


export default function History() {
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [more, setMore] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [range, setRange] = useState<HistoryRange>('all');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [grouped, setGrouped] = useState(() => localStorage.getItem('history.grouped') === '1');
  const [open, setOpen] = useState<Set<string>>(new Set());

  const load = useCallback(
    async (q: string, offset: number) => {
      const rows = await call('history:query', q, PAGE, offset, rangeBounds(range, custom));
      setEntries((prev) => (offset === 0 ? rows : [...prev, ...rows]));
      setMore(rows.length === PAGE);
    },
    [range, custom],
  );

  useEffect(() => {
    const timer = setTimeout(() => void load(query.trim(), 0), 120);
    return () => clearTimeout(timer);
  }, [query, load]);
  useEffect(() => localStorage.setItem('history.grouped', grouped ? '1' : '0'), [grouped]);

  const remove = (id: number) => void call('history:delete', id).then(() => setEntries((list) => list.filter((x) => x.id !== id)));
  const entryRow = (e: HistoryEntry, indent = false) => (
    <div key={e.id} className={`group flex items-center gap-3 px-3 py-2 rounded-[var(--ae-radius-sm)] hover:bg-ae-raised ${indent ? 'pl-9' : ''}`} data-testid="history-row">
      <span className="text-xs text-muted w-12 tabular-nums">{new Date(e.visitedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
      <a
        className="flex-1 min-w-0"
        href={e.url}
        onClick={(ev) => {
          ev.preventDefault();
          if (ev.ctrlKey || ev.metaKey) void call('tab:create', { url: e.url, activate: false });
          else void call('tab:navigate', null, e.url);
        }}
      >
        <div className="text-sm truncate-1">{e.title || displayUrl(e.url)}</div>
        <div className="text-xs text-muted truncate-1">{displayUrl(e.url)}</div>
      </a>
      {e.visitCount > 1 ? <span className="text-[11px] text-muted" title="Visits">{e.visitCount}×</span> : null}
      <button className="ae-icon-btn opacity-0 group-hover:opacity-100" aria-label="Remove from history" onClick={() => remove(e.id)}>
        <Trash2 />
      </button>
    </div>
  );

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
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <select className="ae-input !w-44 !h-8" aria-label="Date" value={range} onChange={(e) => setRange(e.target.value as HistoryRange)}>
          <option value="all">Any time</option>
          <option value="today">Today</option>
          <option value="yesterday">Yesterday</option>
          <option value="week">Last 7 days</option>
          <option value="month">Last 30 days</option>
          <option value="custom">Choose dates</option>
        </select>
        {range === 'custom' ? (
          <>
            <input type="date" className="ae-input !w-40 !h-8" aria-label="From" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
            <input type="date" className="ae-input !w-40 !h-8" aria-label="To" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
          </>
        ) : null}
        <label className="flex items-center gap-2 text-sm ml-auto">
          <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} /> Group by site
        </label>
      </div>
      <div className="glass rim ae-card p-2">
        {entries.length === 0 ? <Empty icon={<HistoryIcon size={24} />} title={query || range !== 'all' ? 'Nothing matches your search' : 'No history yet'} /> : null}
        {grouped
          ? groupBySite(entries).map((row) => {
              const header = row.day !== lastDay ? row.day : null;
              lastDay = row.day;
              const isOpen = open.has(row.key);
              return (
                <div key={row.key}>
                  {header ? <div className="px-3 pt-4 pb-1 text-xs font-semibold uppercase tracking-wide text-muted">{header}</div> : null}
                  {row.entries.length === 1 ? (
                    entryRow(row.entries[0] as HistoryEntry)
                  ) : (
                    <>
                      <button
                        className="w-full flex items-center gap-3 px-3 py-2 rounded-[var(--ae-radius-sm)] hover:bg-ae-raised text-left"
                        data-testid="history-group"
                        aria-expanded={isOpen}
                        onClick={() =>
                          setOpen((prev) => {
                            const next = new Set(prev);
                            if (next.has(row.key)) next.delete(row.key);
                            else next.add(row.key);
                            return next;
                          })
                        }
                      >
                        <span className="w-12 text-muted">{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</span>
                        <span className="flex-1 text-sm truncate-1">{row.host}</span>
                        <span className="text-[11px] text-muted">{row.entries.length} pages</span>
                      </button>
                      {isOpen ? row.entries.map((e) => entryRow(e, true)) : null}
                    </>
                  )}
                </div>
              );
            })
          : entries.map((e) => {
              const day = dayLabel(e.visitedAt);
              const header = day !== lastDay ? day : null;
              lastDay = day;
              return (
                <div key={e.id}>
                  {header ? <div className="px-3 pt-4 pb-1 text-xs font-semibold uppercase tracking-wide text-muted">{header}</div> : null}
                  {entryRow(e)}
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
