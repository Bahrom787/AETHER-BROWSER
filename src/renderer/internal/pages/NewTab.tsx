/**
 * New tab dashboard: a Bento grid of widgets the user can move, resize, add and remove,
 * over the wallpaper chosen in Aether Studio or here.
 */
import {
  Bookmark,
  Bot,
  FolderGit2,
  History as RestoreIcon,
  Layers,
  CalendarDays,
  Check,
  Clock3,
  Cpu,
  GripVertical,
  History as HistoryIcon,
  ImagePlus,
  Link2,
  NotebookPen,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Smile,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { findFreeSpot, resolveLayout } from '@shared/dashboard';
import { WIDGET_TYPES, type Settings, type WidgetLayout, type WidgetType } from '@shared/settings';
import type { BookmarkNode, HistoryEntry, ProcessMetric } from '@shared/types';
import { displayUrl, normalizeInput } from '@shared/url';
import { modelLabel, type AiConnectionStatus } from '@shared/ai';
import type { TabSet } from '@shared/types';
import { StatusDot, statusText } from '@common/ai-status';
import { NamedIcon } from '@common/Icon';
import { call, on } from '@common/api';
import { useCore } from '@common/store';
import { Favicon } from '@common/ui';

const ROW_HEIGHT = 78;
const GAP = 14;

const WIDGET_INFO: Record<WidgetType, { title: string; icon: typeof Clock3; size: [number, number] }> = {
  greeting: { title: 'Greeting', icon: Smile, size: [8, 2] },
  clock: { title: 'Clock', icon: Clock3, size: [4, 2] },
  search: { title: 'Search', icon: Search, size: [12, 1] },
  quicklinks: { title: 'Quick links', icon: Link2, size: [8, 2] },
  favorites: { title: 'Favorites', icon: Bookmark, size: [4, 3] },
  recent: { title: 'Recent', icon: HistoryIcon, size: [4, 3] },
  notes: { title: 'Notes', icon: NotebookPen, size: [4, 3] },
  todo: { title: 'To do', icon: Check, size: [4, 3] },
  calendar: { title: 'Calendar', icon: CalendarDays, size: [4, 3] },
  pomodoro: { title: 'Pomodoro', icon: Timer, size: [4, 2] },
  system: { title: 'System', icon: Cpu, size: [4, 2] },
  continue: { title: 'Continue', icon: RestoreIcon, size: [4, 3] },
  workspaces: { title: 'Workspaces', icon: Layers, size: [4, 3] },
  ai: { title: 'AI server', icon: Bot, size: [4, 2] },
  projects: { title: 'Local projects', icon: FolderGit2, size: [4, 3] },
};

type Dashboard = Settings['dashboard'];

function useDashboard(): [Dashboard | null, (next: Dashboard) => void] {
  const dashboard = useCore((s) => s.settings?.dashboard ?? null);
  return [dashboard, (next) => void useCore.getState().replaceSection('dashboard', next)];
}

function faviconOf(url: string): string | null {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? `${u.origin}/favicon.ico` : null;
  } catch {
    return null;
  }
}

function open(url: string, background = false) {
  if (background) void call('tab:create', { url, activate: false });
  else void call('tab:navigate', null, url);
}

/* ---------- widgets ---------- */

function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function GreetingWidget({ dashboard }: { dashboard: Dashboard }) {
  const now = useNow(60_000);
  const h = now.getHours();
  const part = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  return (
    <div className="h-full flex flex-col justify-center px-2">
      <div className="text-4xl font-semibold tracking-tight">
        {part}
        {dashboard.greetingName ? `, ${dashboard.greetingName}` : ''}
      </div>
      <div className="text-muted mt-1">{now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
    </div>
  );
}

function ClockWidget() {
  const now = useNow(1000);
  return (
    <div className="h-full flex flex-col items-center justify-center">
      <div className="text-5xl font-semibold tabular-nums tracking-tight">{now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</div>
      <div className="text-muted text-sm mt-1 tabular-nums">{now.toLocaleTimeString(undefined, { second: '2-digit' }).padStart(2, '0')}s</div>
    </div>
  );
}

function SearchWidget() {
  const [text, setText] = useState('');
  const engine = useCore((s) => s.settings?.search.engine ?? 'google');
  return (
    <form
      className="h-full flex items-center gap-3 px-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) open(text.trim());
      }}
    >
      <Search size={20} className="text-muted" />
      <input
        className="flex-1 bg-transparent outline-none text-lg"
        placeholder={`Search with ${engine[0]?.toUpperCase()}${engine.slice(1)} or type an address`}
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label="Search or address"
      />
    </form>
  );
}

function QuickLinksWidget({ dashboard, save, editing }: { dashboard: Dashboard; save: (d: Dashboard) => void; editing: boolean }) {
  const [adding, setAdding] = useState<{ title: string; url: string } | null>(null);
  return (
    <div className="h-full flex flex-wrap content-start gap-3 overflow-auto p-1">
      {dashboard.quickLinks.map((l) => (
        <div key={l.id} className="relative group">
          <button
            className="w-20 h-20 rounded-[var(--ae-radius)] bg-ae-raised hover:bg-[var(--ae-accent-soft)] flex flex-col items-center justify-center gap-2 transition-colors"
            onClick={(e) => open(l.url, e.ctrlKey || e.metaKey)}
            title={l.url}
          >
            <Favicon url={faviconOf(l.url)} size={24} />
            <span className="text-[11px] truncate-1 max-w-[72px]">{l.title}</span>
          </button>
          {editing ? (
            <button
              className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[var(--ae-danger)] text-white flex items-center justify-center"
              aria-label={`Remove ${l.title}`}
              onClick={() => save({ ...dashboard, quickLinks: dashboard.quickLinks.filter((x) => x.id !== l.id) })}
            >
              <X size={11} />
            </button>
          ) : null}
        </div>
      ))}
      {adding ? (
        <form
          className="flex flex-col gap-1.5 w-56"
          onSubmit={(e) => {
            e.preventDefault();
            const url = normalizeInput(adding.url.trim());
            save({ ...dashboard, quickLinks: [...dashboard.quickLinks, { id: Math.random().toString(36).slice(2, 10), title: adding.title.trim() || displayUrl(url), url }] });
            setAdding(null);
          }}
        >
          <input className="ae-input !h-8" placeholder="Name" value={adding.title} onChange={(e) => setAdding({ ...adding, title: e.target.value })} autoFocus />
          <input className="ae-input !h-8" placeholder="example.com" value={adding.url} onChange={(e) => setAdding({ ...adding, url: e.target.value })} />
          <div className="flex gap-1.5">
            <button className="ae-btn primary !h-7" type="submit" disabled={!adding.url.trim()}>
              Add
            </button>
            <button className="ae-btn subtle !h-7" type="button" onClick={() => setAdding(null)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button className="w-20 h-20 rounded-[var(--ae-radius)] border border-dashed border-ae-border text-muted flex items-center justify-center hover:bg-ae-raised" aria-label="Add quick link" onClick={() => setAdding({ title: '', url: '' })}>
          <Plus />
        </button>
      )}
    </div>
  );
}

function LinkList({ items, empty }: { items: { key: string; title: string; url: string }[]; empty: string }) {
  if (items.length === 0) return <div className="text-sm text-muted p-2">{empty}</div>;
  return (
    <div className="flex flex-col gap-0.5 overflow-auto h-full">
      {items.map((i) => (
        <button key={i.key} className="flex items-center gap-2.5 px-2 py-1.5 rounded-[var(--ae-radius-sm)] hover:bg-ae-raised text-left" onClick={(e) => open(i.url, e.ctrlKey || e.metaKey)} title={i.url}>
          <Favicon url={faviconOf(i.url)} />
          <span className="text-[13px] truncate-1 flex-1">{i.title || displayUrl(i.url)}</span>
        </button>
      ))}
    </div>
  );
}

function FavoritesWidget() {
  const [items, setItems] = useState<BookmarkNode[]>([]);
  useEffect(() => void call('bookmarks:list').then(setItems), []);
  return (
    <LinkList
      empty="Bookmarks on your bookmarks bar show up here."
      items={items.filter((b) => b.parentId === 'bar' && b.type === 'bookmark' && b.url).map((b) => ({ key: b.id, title: b.title, url: b.url as string }))}
    />
  );
}

function RecentWidget() {
  const [items, setItems] = useState<HistoryEntry[]>([]);
  useEffect(() => void call('history:recent', 12).then(setItems), []);
  return <LinkList empty="Pages you visit will show up here." items={items.map((h) => ({ key: String(h.id), title: h.title, url: h.url }))} />;
}

function NotesWidget({ dashboard, save }: { dashboard: Dashboard; save: (d: Dashboard) => void }) {
  const [text, setText] = useState(dashboard.notes);
  const latest = useRef(dashboard);
  latest.current = dashboard;
  useEffect(() => {
    if (text === latest.current.notes) return;
    const timer = setTimeout(() => save({ ...latest.current, notes: text }), 600);
    return () => clearTimeout(timer);
  }, [text, save]);
  return <textarea className="w-full h-full bg-transparent outline-none resize-none text-sm leading-relaxed" placeholder="Write something…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Notes" />;
}

function TodoWidget({ dashboard, save }: { dashboard: Dashboard; save: (d: Dashboard) => void }) {
  const [text, setText] = useState('');
  const todos = dashboard.todos;
  return (
    <div className="h-full flex flex-col gap-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          save({ ...dashboard, todos: [...todos, { id: Math.random().toString(36).slice(2, 10), text: text.trim(), done: false }] });
          setText('');
        }}
      >
        <input className="ae-input !h-8" placeholder="Add a task" value={text} onChange={(e) => setText(e.target.value)} aria-label="New task" />
      </form>
      <div className="flex-1 overflow-auto flex flex-col gap-0.5">
        {todos.length === 0 ? <div className="text-sm text-muted">Nothing to do.</div> : null}
        {todos.map((t) => (
          <div key={t.id} className="group flex items-center gap-2 px-1 py-1 rounded hover:bg-ae-raised">
            <input type="checkbox" checked={t.done} onChange={() => save({ ...dashboard, todos: todos.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)) })} aria-label={t.text} />
            <span className={`flex-1 text-[13px] ${t.done ? 'line-through text-muted' : ''}`}>{t.text}</span>
            <button className="opacity-0 group-hover:opacity-100 text-muted" aria-label="Delete task" onClick={() => save({ ...dashboard, todos: todos.filter((x) => x.id !== t.id) })}>
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function CalendarWidget() {
  const now = useNow(60_000);
  const [offset, setOffset] = useState(0);
  const view = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const startDay = (view.getDay() + 6) % 7; // Monday first
  const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  const cells = [...Array<null>(startDay).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const isToday = (d: number) => offset === 0 && d === now.getDate();
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'narrow' }));
  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center justify-between mb-2">
        <button className="ae-icon-btn !w-7 !h-7" aria-label="Previous month" onClick={() => setOffset(offset - 1)}>
          ‹
        </button>
        <button className="text-sm font-medium" onClick={() => setOffset(0)}>
          {view.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
        </button>
        <button className="ae-icon-btn !w-7 !h-7" aria-label="Next month" onClick={() => setOffset(offset + 1)}>
          ›
        </button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center text-[12px] flex-1 content-start">
        {weekdays.map((w, i) => (
          <div key={i} className="text-muted text-[11px] py-0.5">
            {w}
          </div>
        ))}
        {cells.map((d, i) => (
          <div key={i} className={`py-1 rounded-md tabular-nums ${d && isToday(d) ? 'bg-ae-accent text-[var(--ae-accent-text)] font-semibold' : ''}`}>
            {d ?? ''}
          </div>
        ))}
      </div>
    </div>
  );
}

function PomodoroWidget({ dashboard }: { dashboard: Dashboard }) {
  const [phase, setPhase] = useState<'focus' | 'break'>('focus');
  const total = (phase === 'focus' ? dashboard.pomodoro.focusMinutes : dashboard.pomodoro.breakMinutes) * 60;
  const [left, setLeft] = useState(total);
  const [running, setRunning] = useState(false);
  useEffect(() => {
    if (!running) setLeft(total);
  }, [total, running]);
  useEffect(() => {
    if (!running) return;
    const end = Date.now() + left * 1000;
    const timer = setInterval(() => {
      const remaining = Math.max(0, Math.round((end - Date.now()) / 1000));
      setLeft(remaining);
      if (remaining === 0) {
        setRunning(false);
        setPhase((p) => (p === 'focus' ? 'break' : 'focus'));
      }
    }, 250);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);
  const mm = String(Math.floor(left / 60)).padStart(2, '0');
  const ss = String(left % 60).padStart(2, '0');
  return (
    <div className="h-full flex items-center gap-4 px-2">
      <div className="relative w-20 h-20 flex-none">
        <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
          <circle cx="18" cy="18" r="16" fill="none" stroke="var(--ae-raised)" strokeWidth="3" />
          <circle cx="18" cy="18" r="16" fill="none" stroke="var(--ae-accent)" strokeWidth="3" strokeDasharray={`${(1 - left / total) * 100.5} 100.5`} strokeLinecap="round" />
        </svg>
      </div>
      <div className="flex-1">
        <div className="text-xs text-muted uppercase tracking-wide">{phase === 'focus' ? 'Focus' : 'Break'}</div>
        <div className="text-3xl font-semibold tabular-nums">
          {mm}:{ss}
        </div>
        <div className="flex gap-1.5 mt-1">
          <button className="ae-icon-btn !w-8 !h-8" aria-label={running ? 'Pause' : 'Start'} onClick={() => setRunning(!running)}>
            {running ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <button
            className="ae-icon-btn !w-8 !h-8"
            aria-label="Reset"
            onClick={() => {
              setRunning(false);
              setLeft(total);
            }}
          >
            <RotateCcw size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}

function SystemWidget() {
  const [metrics, setMetrics] = useState<ProcessMetric[]>([]);
  const tabs = useCore((s) => s.snapshot?.tabs ?? []);
  useEffect(() => {
    const load = () => void call('perf:metrics').then(setMetrics);
    load();
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, []);
  const mem = metrics.reduce((s, m) => s + m.memoryKb, 0) / 1024;
  const cpu = metrics.reduce((s, m) => s + m.cpu, 0);
  return (
    <div className="h-full grid grid-cols-3 items-center text-center">
      {[
        ['Memory', `${Math.round(mem)} MB`],
        ['CPU', `${cpu.toFixed(1)}%`],
        ['Tabs', `${tabs.length - tabs.filter((t) => t.sleeping).length}/${tabs.length}`],
      ].map(([l, v]) => (
        <div key={l}>
          <div className="text-xl font-semibold tabular-nums">{v}</div>
          <div className="text-xs text-muted">{l}</div>
        </div>
      ))}
    </div>
  );
}

/** Recently closed tabs (they come back with their history) and archived workspaces. */
function ContinueWidget() {
  const [closed, setClosed] = useState<{ title: string; url: string }[]>([]);
  const [archived, setArchived] = useState<TabSet[]>([]);
  const tabCount = useCore((s) => s.snapshot?.tabs.length ?? 0);
  useEffect(() => {
    void call('tabs:recentlyClosed').then(setClosed);
    void call('spaces:list', '').then((sets) => setArchived(sets.filter((s) => s.archived).slice(0, 3)));
  }, [tabCount]);
  if (!closed.length && !archived.length) return <div className="text-sm text-muted">Tabs you close and workspaces you archive show here, so you can pick up where you left off.</div>;
  return (
    <div className="h-full flex flex-col gap-1 overflow-y-auto text-sm" data-testid="continue-widget">
      {closed.slice(0, 6).map((c, i) => (
        <button key={`${c.url}-${i}`} className="flex items-center gap-2 text-left px-1.5 py-1 rounded hover:bg-[var(--ae-raised)]" title={c.url} onClick={() => void call('tab:reopenClosed', i)}>
          <Favicon url={faviconOf(c.url)} />
          <span className="truncate-1 flex-1">{c.title || displayUrl(c.url)}</span>
        </button>
      ))}
      {archived.map((s) => (
        <button key={s.id} className="flex items-center gap-2 text-left px-1.5 py-1 rounded hover:bg-[var(--ae-raised)]" onClick={() => void call('spaces:restore', s.id)}>
          <span style={{ color: s.color }}>
            <NamedIcon name={s.icon} size={14} />
          </span>
          <span className="truncate-1 flex-1">{s.name}</span>
          <span className="text-xs text-muted">{s.tabs.length} tabs</span>
        </button>
      ))}
    </div>
  );
}

function WorkspacesWidget() {
  const snapshot = useCore((s) => s.snapshot);
  if (!snapshot) return null;
  return (
    <div className="h-full flex flex-col gap-1 overflow-y-auto text-sm">
      {[...snapshot.workspaces]
        .sort((a, b) => a.order - b.order)
        .map((w) => {
          const count = snapshot.tabs.filter((t) => t.workspaceId === w.id).length;
          const active = w.id === snapshot.activeWorkspaceId;
          return (
            <button
              key={w.id}
              className={`flex items-center gap-2 text-left px-1.5 py-1 rounded hover:bg-[var(--ae-raised)] ${active ? 'bg-[var(--ae-raised)]' : ''}`}
              aria-current={active ? 'true' : undefined}
              onClick={() => void call('workspace:activate', w.id)}
            >
              <span style={{ color: w.color }}>
                <NamedIcon name={w.icon} size={14} />
              </span>
              <span className="truncate-1 flex-1">{w.name}</span>
              <span className="text-xs text-muted">{count} tabs</span>
            </button>
          );
        })}
      <button className="text-left text-xs text-muted px-1.5 py-1 hover:underline" onClick={() => open('aether://settings/#workspaces')}>
        Manage workspaces and saved sets
      </button>
    </div>
  );
}

/** The state Aether last saw for the active AI connection; "Check now" asks the server again. */
function AiWidget() {
  const providers = useCore((s) => s.settings?.ai.providers ?? []);
  const activeId = useCore((s) => s.settings?.ai.activeProviderId ?? null);
  const provider = providers.find((p) => p.id === activeId) ?? providers[0] ?? null;
  const [status, setStatus] = useState<AiConnectionStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const providerId = provider?.id ?? null;
  useEffect(() => {
    if (!providerId) return;
    void call('ai:status', providerId).then(setStatus);
    return on('ai:status', (s) => s.providerId === providerId && setStatus(s));
  }, [providerId]);
  if (!provider) {
    return (
      <div className="text-sm text-muted">
        No AI connection yet.{' '}
        <button className="underline" onClick={() => open('aether://settings/#ai')}>
          Set one up
        </button>
      </div>
    );
  }
  const model = status?.state === 'online' ? status.models.find((m) => m.loaded) ?? status.models[0] : undefined;
  return (
    <div className="h-full flex flex-col justify-between text-sm" data-testid="ai-widget">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <StatusDot status={status} />
          <span className="font-medium truncate-1">{provider.name}</span>
        </div>
        <div className="text-xs text-muted truncate-1 mt-0.5">{statusText(status, checking)}</div>
        {model ? <div className="text-xs truncate-1 mt-0.5">{modelLabel(model)}</div> : null}
      </div>
      <div className="flex gap-1.5">
        <button className="ae-btn subtle !h-7 text-xs" onClick={() => open('aether://ai/')}>
          Open AI chat
        </button>
        <button
          className="ae-btn subtle !h-7 text-xs"
          disabled={checking}
          onClick={() => {
            setChecking(true);
            void call('ai:check', provider.id)
              .then(setStatus)
              .catch(() => undefined)
              .finally(() => setChecking(false));
          }}
        >
          {checking ? 'Checking…' : 'Check now'}
        </button>
      </div>
    </div>
  );
}

function ProjectsWidget() {
  const projects = useCore((s) => s.settings?.developer.projects ?? []);
  if (!projects.length) return <div className="text-sm text-muted">Add your local dev servers in Dev Studio, on the Local tab, and they show here.</div>;
  return (
    <div className="h-full flex flex-col gap-1 overflow-y-auto text-sm">
      {projects.map((p) => (
        <button key={p.id} className="flex flex-col text-left px-1.5 py-1 rounded hover:bg-[var(--ae-raised)]" onClick={() => open(p.url)}>
          <span className="truncate-1">{p.name}</span>
          <span className="text-xs text-muted truncate-1">{p.url}</span>
        </button>
      ))}
    </div>
  );
}

/* ---------- grid ---------- */

function WidgetBody({ type, dashboard, save, editing }: { type: WidgetType; dashboard: Dashboard; save: (d: Dashboard) => void; editing: boolean }) {
  switch (type) {
    case 'greeting':
      return <GreetingWidget dashboard={dashboard} />;
    case 'clock':
      return <ClockWidget />;
    case 'search':
      return <SearchWidget />;
    case 'quicklinks':
      return <QuickLinksWidget dashboard={dashboard} save={save} editing={editing} />;
    case 'favorites':
      return <FavoritesWidget />;
    case 'recent':
      return <RecentWidget />;
    case 'notes':
      return <NotesWidget dashboard={dashboard} save={save} />;
    case 'todo':
      return <TodoWidget dashboard={dashboard} save={save} />;
    case 'calendar':
      return <CalendarWidget />;
    case 'pomodoro':
      return <PomodoroWidget dashboard={dashboard} />;
    case 'system':
      return <SystemWidget />;
    case 'continue':
      return <ContinueWidget />;
    case 'workspaces':
      return <WorkspacesWidget />;
    case 'ai':
      return <AiWidget />;
    case 'projects':
      return <ProjectsWidget />;
  }
}

interface DragState {
  id: string;
  mode: 'move' | 'resize';
  startX: number;
  startY: number;
  origin: WidgetLayout;
}

function Grid({ dashboard, save, editing }: { dashboard: Dashboard; save: (d: Dashboard) => void; editing: boolean }) {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [preview, setPreview] = useState<WidgetLayout[] | null>(null);
  const widgets = preview ?? dashboard.widgets;

  const cell = () => {
    const width = gridRef.current?.clientWidth ?? 1200;
    return { w: (width - GAP * 11) / 12 + GAP, h: ROW_HEIGHT + GAP };
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const c = cell();
    const dx = Math.round((e.clientX - drag.startX) / c.w);
    const dy = Math.round((e.clientY - drag.startY) / c.h);
    const changed: WidgetLayout =
      drag.mode === 'move' ? { ...drag.origin, x: drag.origin.x + dx, y: drag.origin.y + dy } : { ...drag.origin, w: drag.origin.w + dx, h: drag.origin.h + dy };
    setPreview(resolveLayout(dashboard.widgets.map((w) => (w.id === drag.id ? changed : w)), drag.id));
  };
  const onUp = () => {
    if (drag && preview) save({ ...dashboard, widgets: preview });
    setDrag(null);
    setPreview(null);
  };

  return (
    <div
      ref={gridRef}
      className="grid grid-cols-12"
      style={{ gap: GAP, gridAutoRows: ROW_HEIGHT }}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      {widgets.map((w) => {
        const info = WIDGET_INFO[w.type];
        const start = (mode: DragState['mode']) => (e: React.PointerEvent) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          setDrag({ id: w.id, mode, startX: e.clientX, startY: e.clientY, origin: w });
        };
        return (
          <section
            key={w.id}
            className={`glass liquid rim rounded-[calc(var(--ae-radius)+6px)] relative min-w-0 overflow-hidden ${drag?.id === w.id ? 'ring-2 ring-[var(--ae-accent)]' : ''}`}
            style={{ gridColumn: `${w.x + 1} / span ${w.w}`, gridRow: `${w.y + 1} / span ${w.h}`, transition: drag ? 'none' : 'all 180ms ease' }}
            aria-label={info.title}
          >
            {editing ? (
              <div className="absolute top-0 inset-x-0 h-8 flex items-center gap-1.5 px-2 z-10 bg-[var(--ae-surface-solid)] cursor-grab touch-none" onPointerDown={start('move')} onPointerMove={onMove} onPointerUp={onUp}>
                <GripVertical size={14} className="text-muted" />
                <span className="text-xs flex-1">{info.title}</span>
                <button
                  className="text-muted hover:text-[var(--ae-danger)]"
                  aria-label={`Remove ${info.title}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => save({ ...dashboard, widgets: dashboard.widgets.filter((x) => x.id !== w.id) })}
                >
                  <X size={14} />
                </button>
              </div>
            ) : null}
            <div className={`h-full ${w.type === 'search' ? 'p-2' : 'p-4'} ${editing ? 'pt-10 pointer-events-none opacity-80' : ''}`}>
              <WidgetBody type={w.type} dashboard={dashboard} save={save} editing={editing} />
            </div>
            {editing ? (
              <div
                className="absolute bottom-0 right-0 w-5 h-5 cursor-se-resize z-10 touch-none"
                style={{ background: 'linear-gradient(135deg, transparent 50%, var(--ae-accent) 50%)', borderBottomRightRadius: 'inherit' }}
                onPointerDown={start('resize')}
                onPointerMove={onMove}
                onPointerUp={onUp}
                aria-label={`Resize ${info.title}`}
              />
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

function CustomizePanel({ dashboard, save, onClose }: { dashboard: Dashboard; save: (d: Dashboard) => void; onClose: () => void }) {
  const settings = useCore((s) => s.settings);
  const update = useCore((s) => s.updateSettings);
  const present = new Set(dashboard.widgets.map((w) => w.type));
  if (!settings) return null;
  const bg = settings.appearance.background;
  const addWidget = (type: WidgetType) => {
    const [w, h] = WIDGET_INFO[type].size;
    const spot = findFreeSpot(dashboard.widgets, w, h);
    save({ ...dashboard, widgets: [...dashboard.widgets, { id: `${type}-${Math.random().toString(36).slice(2, 7)}`, type, w, h, ...spot }] });
  };
  return (
    <div className="fixed right-6 bottom-20 w-80 glass-solid rim rounded-[var(--ae-radius)] p-4 z-30 flex flex-col gap-4 text-sm">
      <div className="flex items-center">
        <span className="font-semibold flex-1">Customize</span>
        <button className="ae-icon-btn !w-7 !h-7" aria-label="Close" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={dashboard.minimal} onChange={(e) => save({ ...dashboard, minimal: e.target.checked })} /> Minimal: only the search box, no widgets
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted">Your name for the greeting</span>
        <input className="ae-input !h-8" value={dashboard.greetingName} maxLength={60} onChange={(e) => save({ ...dashboard, greetingName: e.target.value })} />
      </label>
      <div>
        <div className="text-xs text-muted mb-1.5">Add widget</div>
        <div className="grid grid-cols-2 gap-1.5">
          {WIDGET_TYPES.map((t) => {
            const Icon = WIDGET_INFO[t].icon;
            return (
              <button key={t} className="ae-btn subtle !justify-start !h-8 text-xs" onClick={() => addWidget(t)}>
                <Icon size={14} /> {WIDGET_INFO[t].title}
                {present.has(t) ? <span className="ml-auto text-muted">✓</span> : null}
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <div className="text-xs text-muted mb-1.5">Wallpaper</div>
        <div className="flex flex-wrap gap-1.5">
          {(['shader', 'gradient', 'solid'] as const).map((t) => (
            <button key={t} className={`ae-btn !h-7 text-xs ${bg.type === t ? 'primary' : 'subtle'}`} onClick={() => void update({ appearance: { background: { type: t } } })}>
              {t === 'shader' ? 'Liquid' : t[0]?.toUpperCase() + t.slice(1)}
            </button>
          ))}
          <button
            className={`ae-btn !h-7 text-xs ${bg.type === 'image' || bg.type === 'video' ? 'primary' : 'subtle'}`}
            onClick={async () => {
              const picked = await call('media:pickWallpaper');
              if (picked) await update({ appearance: { background: { type: picked.type, value: picked.id } } });
            }}
          >
            <ImagePlus size={13} /> Image or video…
          </button>
        </div>
        <label className="flex items-center gap-2 mt-2 text-xs text-muted">
          Dim
          <input type="range" className="ae-range flex-1" min={0} max={0.9} step={0.05} value={bg.dim} onChange={(e) => void update({ appearance: { background: { dim: Number(e.target.value) } } })} />
        </label>
        <label className="flex items-center gap-2 mt-2 text-xs">
          <input type="checkbox" checked={dashboard.showWallpaper} onChange={(e) => save({ ...dashboard, showWallpaper: e.target.checked })} /> Show wallpaper on new tabs
        </label>
      </div>
      <button
        className="ae-btn subtle text-xs"
        onClick={() => void call('settings:reset', 'dashboard')}
      >
        Reset dashboard layout
      </button>
    </div>
  );
}

export default function NewTab() {
  const [dashboard, save] = useDashboard();
  const [editing, setEditing] = useState(false);
  const saveMemo = useMemo(() => save, [save]);
  if (!dashboard) return null;
  return (
    <div className="min-h-screen px-[clamp(16px,5vw,72px)] py-10">
      <div className="max-w-[1280px] mx-auto">
        {dashboard.minimal && !editing ? (
          <div className="max-w-[720px] mx-auto pt-[22vh]" data-testid="newtab-minimal">
            <section className="glass liquid rim rounded-[calc(var(--ae-radius)+6px)] p-2" aria-label="Search">
              <SearchWidget />
            </section>
          </div>
        ) : (
          <Grid dashboard={dashboard} save={saveMemo} editing={editing} />
        )}
        {dashboard.widgets.length === 0 && !dashboard.minimal ? (
          <div className="text-center text-muted py-24">
            Your dashboard is empty. Use <b>Customize</b> to add widgets.
          </div>
        ) : null}
      </div>
      <div className="fixed right-6 bottom-6 flex gap-2 z-20">
        <button className={`ae-btn ${editing ? 'primary' : 'subtle glass'}`} onClick={() => setEditing(!editing)}>
          <Settings2 size={15} /> {editing ? 'Done' : 'Customize'}
        </button>
      </div>
      {editing ? <CustomizePanel dashboard={dashboard} save={saveMemo} onClose={() => setEditing(false)} /> : null}
    </div>
  );
}

