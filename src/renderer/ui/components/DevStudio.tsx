/**
 * Dev Studio sections added to the developer panel: console errors, Core Web Vitals, visual
 * comparison, the page's colour palette, a contrast checker, social/SEO tags and side-by-side
 * screen sizes. "Explain with AI" only opens the assistant with the chosen text attached and a
 * preview; nothing is sent until the user presses Send.
 */
import { Bot, Columns3, Gauge, Diff, RefreshCw, SquareTerminal, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { contrastGrades, parseColor, toHex } from '@shared/color';
import type { ConsoleEntry, PageMeta, PagePerformance, PaletteColor, VisualDiff } from '@shared/types';
import { hostOf } from '@shared/url';
import { call } from '@common/api';
import { useCore } from '@common/store';
import { Empty } from '@common/ui';
import { useUi } from '../store';

function errorText(e: unknown): string {
  return e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e);
}

function copy(text: string) {
  void navigator.clipboard.writeText(text).then(() => useUi.getState().notify('success', 'Copied'));
}

/** Opens the assistant with diagnostics attached; the user reviews and sends. */
export function askAi(tabId: string, label: string, text: string): void {
  const tab = useCore.getState().snapshot?.tabs.find((t) => t.id === tabId);
  useUi.getState().set({
    sidePanel: 'ai',
    pendingAiText: { kind: 'ai', action: 'dev-diagnose', text: text.slice(0, 60_000), tabId, label: `${label}${tab ? ` from ${hostOf(tab.url)}` : ''}` },
  });
}

function AskAiButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button className="ae-btn subtle !h-7 text-[11px]" onClick={onClick} disabled={disabled} title="Opens the assistant with this attached. You see what will be sent first.">
      <Bot size={13} /> Explain with AI
    </button>
  );
}

// ---------------- console ----------------

export function ConsoleTab({ tabId }: { tabId: string }) {
  const [entries, setEntries] = useState<ConsoleEntry[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const load = useCallback(() => {
    call('dev:console', tabId).then(setEntries, () => setEntries([]));
  }, [tabId]);
  useEffect(() => {
    load();
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [load]);
  if (!entries) return <div className="p-3 text-[12px] text-muted">Reading the console…</div>;
  const chosen = picked.size ? entries.filter((_, i) => picked.has(i)) : entries.filter((e) => e.level === 'error');
  const describe = (e: ConsoleEntry) => `[${e.level}] ${e.message}${e.source ? `\n    at ${e.source}${e.line ? `:${e.line}` : ''}` : ''}`;
  return (
    <div className="px-3 pb-3 text-[12px]">
      <div className="flex items-center gap-2 mb-2">
        <span className="text-muted flex-1">
          {entries.filter((e) => e.level === 'error').length} errors, {entries.filter((e) => e.level === 'warning').length} warnings since the page loaded
        </span>
        <AskAiButton disabled={!chosen.length} onClick={() => askAi(tabId, picked.size ? 'Selected console messages' : 'Console errors', chosen.map(describe).join('\n\n'))} />
        <button
          className="ae-icon-btn !w-7 !h-7"
          aria-label="Clear console list"
          onClick={() => {
            setPicked(new Set());
            void call('dev:clearConsole', tabId).then(load);
          }}
        >
          <Trash2 size={13} />
        </button>
      </div>
      {entries.length === 0 ? <Empty icon={<SquareTerminal size={20} />} title="No errors or warnings" /> : null}
      <div className="flex flex-col" data-testid="console-list">
        {entries.map((e, i) => (
          <label key={i} className="flex gap-2 py-1.5 border-b border-[var(--ae-border)] cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={picked.has(i)}
              onChange={(ev) => {
                const next = new Set(picked);
                if (ev.target.checked) next.add(i);
                else next.delete(i);
                setPicked(next);
              }}
              aria-label={`Choose message ${i + 1}`}
            />
            <span className="flex-1 min-w-0">
              <span className={`font-mono break-words select-text ${e.level === 'error' ? 'text-[var(--ae-danger)]' : 'text-[var(--ae-warning)]'}`}>{e.message}</span>
              {e.source ? (
                <span className="block text-[11px] text-muted truncate-1" title={e.source}>
                  {e.source}
                  {e.line ? `:${e.line}` : ''}
                </span>
              ) : null}
            </span>
          </label>
        ))}
      </div>
      <p className="text-[11px] text-muted mt-3">
        Network requests, all console levels and stack traces are in DevTools. Choose messages to explain only those; otherwise all errors are attached.
      </p>
    </div>
  );
}

// ---------------- performance ----------------

const kb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`);

function grade(value: number | null, good: number, poor: number): string {
  if (value === null) return '';
  return value <= good ? 'good' : value <= poor ? 'needs work' : 'poor';
}

export function PerformanceTab({ tabId, timing }: { tabId: string; timing?: Record<string, number> | null }) {
  const [data, setData] = useState<PagePerformance | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(() => {
    setError(null);
    call('dev:performance', tabId).then(setData, (e) => setError(errorText(e)));
  }, [tabId]);
  useEffect(run, [run]);
  if (error) return <div className="p-3 text-[12px] text-[var(--ae-danger)]">{error}</div>;
  if (!data) return <div className="p-3 text-[12px] text-muted">Reading what the page recorded…</div>;
  const rows: [string, string, string][] = [
    ['Largest paint (LCP)', data.lcp === null ? 'not recorded' : `${data.lcp} ms`, grade(data.lcp, 2500, 4000)],
    ['First paint (FCP)', data.fcp === null ? 'not recorded' : `${data.fcp} ms`, grade(data.fcp, 1800, 3000)],
    ['Layout shift (CLS)', String(data.cls), grade(data.cls, 0.1, 0.25)],
    ['DOM elements', String(data.domNodes), data.domNodes > 1500 ? 'large' : ''],
    ['JavaScript memory', data.heapUsed === null ? 'not available' : kb(data.heapUsed), ''],
  ];
  const resources = Object.entries(data.resources).sort((a, b) => b[1].bytes - a[1].bytes);
  const summary = [
    ...rows.map(([k, v, g]) => `${k}: ${v}${g ? ` (${g})` : ''}`),
    ...resources.map(([type, r]) => `${type}: ${r.count} files, ${kb(r.bytes)}, slowest ${r.slowest} ms`),
    ...(timing ? Object.entries(timing).map(([k, v]) => `${k}: ${v}`) : []),
  ].join('\n');
  return (
    <div className="px-3 pb-3 text-[12px]" data-testid="perf-report">
      <div className="flex items-center gap-2 mb-2">
        <span className="text-muted flex-1">Measured by the page since it loaded. Reload the page for a fresh run.</span>
        <AskAiButton onClick={() => askAi(tabId, 'Performance figures', summary)} />
        <button className="ae-icon-btn !w-7 !h-7" aria-label="Measure again" onClick={run}>
          <RefreshCw size={13} />
        </button>
      </div>
      {rows.map(([k, v, g]) => (
        <div key={k} className="flex gap-3 py-1.5 border-b border-[var(--ae-border)]">
          <span className="w-36 shrink-0 text-muted">{k}</span>
          <span className="flex-1">{v}</span>
          {g ? <span className={g === 'good' ? 'text-[var(--ae-success)]' : g === 'poor' || g === 'large' ? 'text-[var(--ae-danger)]' : 'text-[var(--ae-warning)]'}>{g}</span> : null}
        </div>
      ))}
      {resources.length ? (
        <table className="w-full mt-3 text-[11.5px]">
          <thead>
            <tr className="text-muted text-left">
              <th className="font-normal">Resources</th>
              <th className="font-normal">Files</th>
              <th className="font-normal">Transferred</th>
              <th className="font-normal">Slowest</th>
            </tr>
          </thead>
          <tbody>
            {resources.map(([type, r]) => (
              <tr key={type}>
                <td>{type}</td>
                <td>{r.count}</td>
                <td>{kb(r.bytes)}</td>
                <td>{r.slowest} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <p className="text-[11px] text-muted mt-3">Thresholds follow Google’s Core Web Vitals. For a full profile, use the Performance panel in DevTools.</p>
    </div>
  );
}

// ---------------- visual comparison ----------------

export function CompareTab({ tabId }: { tabId: string }) {
  const [baseline, setBaseline] = useState<{ dataUrl: string; width: number; height: number } | null>(null);
  const [diff, setDiff] = useState<VisualDiff | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const take = async () => {
    setBusy(true);
    setError(null);
    setDiff(null);
    try {
      setBaseline(await call('dev:baseline', tabId));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const compare = async () => {
    setBusy(true);
    setError(null);
    try {
      setDiff(await call('dev:compare', tabId));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="px-3 pb-3 text-[12px] flex flex-col gap-2">
      <p className="text-muted">Take a “before” picture of the visible area, change the page (edit CSS, switch a branch, reload), then compare.</p>
      <div className="flex gap-2">
        <button className="ae-btn subtle !h-8" onClick={() => void take()} disabled={busy}>
          {baseline ? 'Retake “before”' : 'Take “before”'}
        </button>
        <button className="ae-btn primary !h-8" onClick={() => void compare()} disabled={busy || !baseline}>
          <Diff size={14} /> Compare now
        </button>
      </div>
      {error ? <div className="text-[var(--ae-danger)]">{error}</div> : null}
      {baseline && !diff ? <img src={baseline.dataUrl} alt="Before" className="rounded-md border border-[var(--ae-border)] max-h-40 self-start" /> : null}
      {diff ? (
        <div className="flex flex-col gap-1.5" data-testid="visual-diff">
          <div>
            <strong>{diff.changedPixels === 0 ? 'No visible change' : `${(diff.changedRatio * 100).toFixed(2)}% of pixels changed`}</strong>
            <span className="text-muted">
              {' '}
              ({diff.changedPixels.toLocaleString()} of {(diff.width * diff.height).toLocaleString()}){diff.sizeChanged ? ', the view changed size, so only the overlap was compared' : ''}
            </span>
          </div>
          <img src={diff.diffDataUrl} alt="Changed pixels in red" className="rounded-md border border-[var(--ae-border)]" />
          <span className="text-[11px] text-muted">Changed pixels are red over a faded copy of the current view.</span>
        </div>
      ) : null}
    </div>
  );
}

// ---------------- palette and contrast ----------------

export function PaletteSection({ tabId }: { tabId: string }) {
  const [colors, setColors] = useState<PaletteColor[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <section>
      <div className="font-medium mb-1.5 flex items-center gap-2">
        <span className="flex-1">Page palette</span>
        <button className="ae-btn subtle !h-7 text-[11px]" onClick={() => call('dev:palette', tabId).then(setColors, (e) => setError(errorText(e)))}>
          {colors ? 'Read again' : 'Read colours'}
        </button>
      </div>
      {error ? <div className="text-[var(--ae-danger)]">{error}</div> : null}
      {colors && colors.length === 0 ? <div className="text-muted">No colours found.</div> : null}
      {colors?.length ? (
        <>
          <div className="grid grid-cols-6 gap-1" data-testid="palette">
            {colors.map((c) => (
              <button
                key={c.color}
                className="h-9 rounded-md border border-[var(--ae-border)]"
                style={{ background: c.color }}
                title={`${c.color} · used ${c.count}× as ${c.uses.join(', ')} · click to copy`}
                aria-label={`Copy ${c.color}`}
                onClick={() => copy(c.color)}
              />
            ))}
          </div>
          <button className="text-[11px] text-muted hover:underline mt-1" onClick={() => copy(colors.map((c, i) => `--color-${i + 1}: ${c.color};`).join('\n'))}>
            Copy as CSS variables
          </button>
        </>
      ) : null}
    </section>
  );
}

export function ContrastSection() {
  const [fg, setFg] = useState('#1f2937');
  const [bg, setBg] = useState('#ffffff');
  const a = parseColor(fg);
  const b = parseColor(bg);
  const g = a && b ? contrastGrades(a, b) : null;
  const mark = (ok: boolean) => <span className={ok ? 'text-[var(--ae-success)]' : 'text-[var(--ae-danger)]'}>{ok ? 'pass' : 'fail'}</span>;
  return (
    <section>
      <div className="font-medium mb-1.5">Contrast checker</div>
      <div className="flex items-center gap-2 mb-2">
        {(
          [
            ['Text', fg, setFg],
            ['Background', bg, setBg],
          ] as const
        ).map(([label, value, set]) => (
          <label key={label} className="flex items-center gap-1 text-[11px] text-muted">
            <input type="color" value={parseColor(value) ? toHex(parseColor(value)!) : '#000000'} onChange={(e) => set(e.target.value)} aria-label={`${label} colour`} />
            <input className="ae-input !h-7 w-24 font-mono" value={value} onChange={(e) => set(e.target.value)} aria-label={`${label} colour value`} spellCheck={false} />
          </label>
        ))}
      </div>
      {g ? (
        <div className="flex items-center gap-3">
          <div className="px-3 py-2 rounded-md border border-[var(--ae-border)]" style={{ color: toHex(a!), background: toHex(b!) }}>
            Aa Sample
          </div>
          <div className="text-[11.5px] leading-5" data-testid="contrast-result">
            <div>
              <strong>{g.ratio.toFixed(2)}:1</strong>
            </div>
            <div>
              AA text {mark(g.aaNormal)} · AA large {mark(g.aaLarge)}
            </div>
            <div>
              AAA text {mark(g.aaaNormal)} · AAA large {mark(g.aaaLarge)}
            </div>
          </div>
        </div>
      ) : (
        <div className="text-muted">Enter colours as #hex or rgb().</div>
      )}
    </section>
  );
}

// ---------------- social and SEO tags ----------------

export function SocialSection({ meta }: { meta: PageMeta }) {
  const get = (key: string) => meta.social.find((s) => s.key === key)?.value ?? null;
  const title = get('og:title') ?? get('twitter:title');
  const description = get('og:description') ?? get('twitter:description') ?? meta.description;
  const image = get('og:image') ?? get('twitter:image');
  const site = get('og:site_name');
  return (
    <div className="mt-3">
      <div className="font-medium text-[12px] mb-1.5">Link preview (Open Graph)</div>
      {title || image ? (
        <div className="rounded-[var(--ae-radius-sm)] border border-[var(--ae-border)] overflow-hidden text-[12px] mb-2" data-testid="og-preview">
          {image && /^https:\/\//.test(image) ? <img src={image} alt="" className="w-full max-h-40 object-cover" referrerPolicy="no-referrer" /> : null}
          <div className="p-2">
            {site ? <div className="text-[11px] text-muted uppercase">{site}</div> : null}
            <div className="font-medium">{title ?? '(no og:title)'}</div>
            {description ? <div className="text-muted line-clamp-2">{description}</div> : null}
          </div>
        </div>
      ) : (
        <div className="text-[12px] text-muted mb-2">This page has no Open Graph title or image, so shared links show only the address.</div>
      )}
      {meta.social.length ? (
        <div className="text-[11.5px]">
          {meta.social.map((s, i) => (
            <div key={i} className="flex gap-2 py-1 border-b border-[var(--ae-border)]">
              <span className="w-36 shrink-0 text-muted font-mono truncate-1" title={s.key}>
                {s.key}
              </span>
              <span className="flex-1 min-w-0 break-words select-text">{s.value}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ---------------- side-by-side sizes ----------------

const SIDE_BY_SIDE = [
  { name: 'Phone', width: 390, height: 844, scale: 3, mobile: true },
  { name: 'Tablet', width: 820, height: 1180, scale: 2, mobile: true },
  { name: 'Desktop', width: 1440, height: 900, scale: 1, mobile: false },
];

export function SideBySideSection({ tabId }: { tabId: string }) {
  const [chosen, setChosen] = useState<string[]>(SIDE_BY_SIDE.map((s) => s.name));
  const sizes = SIDE_BY_SIDE.filter((s) => chosen.includes(s.name));
  return (
    <section className="mt-3 pt-3 border-t border-[var(--ae-border)]">
      <div className="font-medium text-[12px] mb-1 flex items-center gap-1.5">
        <Columns3 size={14} /> Several sizes side by side
      </div>
      <p className="text-[11px] text-muted mb-1.5">Opens copies of this page in split view, each at one size and shrunk to fit. Copies use the same profile and cookies.</p>
      <div className="flex gap-3 mb-2 text-[12px]">
        {SIDE_BY_SIDE.map((s) => (
          <label key={s.name} className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={chosen.includes(s.name)}
              onChange={(e) => setChosen(e.target.checked ? [...chosen, s.name] : chosen.filter((n) => n !== s.name))}
            />
            {s.name} <span className="text-muted">{s.width}</span>
          </label>
        ))}
      </div>
      <button
        className="ae-btn primary !h-8"
        disabled={sizes.length < 2}
        onClick={() => void call('dev:multiView', tabId, sizes).catch((e) => useUi.getState().notify('error', errorText(e)))}
      >
        <Gauge size={14} /> Show side by side
      </button>
    </section>
  );
}
