/**
 * AETHER Dev Studio side panel: page info with SEO and Open Graph tags, accessibility check,
 * console errors, performance figures, temporary CSS, responsive viewport (one size or several
 * side by side), visual comparison, colour picker, page palette, contrast checker, gradient
 * generator, JSON formatter, screenshots and local projects. Network requests stay in the
 * standard DevTools.
 */
import { Accessibility, Braces, Camera, Code2, Copy, Diff, FolderGit2, Gauge, Info, Monitor, Palette, Pipette, Plus, Smartphone, SquareTerminal, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { A11yIssue, PageInfo } from '@shared/types';
import { isLocalDevUrl, normalizeInput } from '@shared/url';
import { call } from '@common/api';
import { useCore } from '@common/store';
import { Empty } from '@common/ui';
import { useTargetTab } from '../hooks';
import { useUi } from '../store';
import { askAi, CompareTab, ConsoleTab, ContrastSection, PaletteSection, PerformanceTab, SideBySideSection, SocialSection } from './DevStudio';

type DevTab = 'info' | 'a11y' | 'console' | 'perf' | 'css' | 'viewport' | 'compare' | 'tools' | 'projects';

const DEVICE_PRESETS = [
  { name: 'iPhone SE', width: 375, height: 667, scale: 2, mobile: true },
  { name: 'iPhone 15 Pro', width: 393, height: 852, scale: 3, mobile: true },
  { name: 'Pixel 8', width: 412, height: 915, scale: 2.625, mobile: true },
  { name: 'iPad Air', width: 820, height: 1180, scale: 2, mobile: true },
  { name: 'Laptop', width: 1366, height: 768, scale: 1, mobile: false },
  { name: 'Desktop HD', width: 1920, height: 1080, scale: 1, mobile: false },
];

function errorText(e: unknown): string {
  return e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e);
}

function copy(text: string) {
  void navigator.clipboard.writeText(text).then(() => useUi.getState().notify('success', 'Copied'));
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-1.5 border-b border-[var(--ae-border)] text-[12px]">
      <span className="w-28 shrink-0 text-muted">{label}</span>
      <span className="flex-1 min-w-0 break-words select-text">{children}</span>
    </div>
  );
}

function InfoTab({ tabId }: { tabId: string }) {
  const [info, setInfo] = useState<PageInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setInfo(null);
    setError(null);
    call('dev:pageInfo', tabId).then(setInfo, (e) => setError(errorText(e)));
  }, [tabId]);
  if (error) return <div className="p-3 text-[12px] text-[var(--ae-danger)]">{error}</div>;
  if (!info) return <div className="p-3 text-[12px] text-muted">Reading page…</div>;
  const t = info.timing;
  return (
    <div className="px-3 pb-3">
      <Row label="Title">{info.title || '—'}</Row>
      <Row label="URL">{info.url}</Row>
      <Row label="Connection">{info.security === 'secure' ? 'Secure (HTTPS)' : info.security === 'insecure' ? 'Not secure' : info.security === 'local' ? 'Local (this computer, not encrypted)' : info.security}</Row>
      {info.certificate ? (
        <>
          <Row label="Certificate">{info.certificate.subject}</Row>
          <Row label="Issued by">{info.certificate.issuer}</Row>
          <Row label="Valid until">{new Date(info.certificate.validTo * 1000).toLocaleDateString()}</Row>
        </>
      ) : null}
      <Row label="Cookies">{info.cookies}</Row>
      <Row label="Zoom">{Math.round(info.zoom * 100)}%</Row>
      <Row label="Language">{info.meta.lang ?? '—'}</Row>
      <Row label="Viewport meta">{info.meta.viewport ?? '—'}</Row>
      <Row label="Description">{info.meta.description ?? '—'}</Row>
      <Row label="Generator">{info.meta.generator ?? '—'}</Row>
      <Row label="Canonical">{info.meta.canonical ?? '—'}</Row>
      <Row label="Robots">{info.meta.robots ?? '—'}</Row>
      {info.meta.keywords ? <Row label="Keywords">{info.meta.keywords}</Row> : null}
      {info.meta.author ? <Row label="Author">{info.meta.author}</Row> : null}
      {info.meta.themeColor ? <Row label="Theme colour">{info.meta.themeColor}</Row> : null}
      {info.meta.manifest ? <Row label="Web app manifest">{info.meta.manifest}</Row> : null}
      {info.meta.icons.length ? <Row label="Icons">{info.meta.icons.join('\n')}</Row> : null}
      {t ? (
        <>
          <Row label="DOM ready">{Math.round(t.domContentLoaded ?? 0)} ms</Row>
          <Row label="Load">{Math.round(t.load ?? 0)} ms</Row>
          {t.firstContentfulPaint ? <Row label="First paint">{Math.round(t.firstContentfulPaint)} ms</Row> : null}
          {t.transferSize ? <Row label="Transferred">{Math.round(t.transferSize / 1024)} KB</Row> : null}
        </>
      ) : null}
      <SocialSection meta={info.meta} />
    </div>
  );
}

function A11yTab({ tabId }: { tabId: string }) {
  const [issues, setIssues] = useState<A11yIssue[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = () => {
    setIssues(null);
    setError(null);
    call('dev:a11y', tabId).then(setIssues, (e) => setError(errorText(e)));
  };
  useEffect(run, [tabId]);
  return (
    <div className="px-3 pb-3">
      <div className="flex items-center gap-2 mb-2">
        <span className="text-[12px] text-muted flex-1">
          {issues ? `${issues.filter((i) => i.severity === 'error').length} errors, ${issues.filter((i) => i.severity === 'warning').length} warnings` : error ? '' : 'Checking…'}
        </span>
        {issues?.length ? (
          <button
            className="ae-btn subtle !h-7 text-[11px]"
            onClick={() => askAi(tabId, 'Accessibility findings', issues.map((i) => `[${i.severity}] ${i.rule}: ${i.message}${i.selector ? ` (${i.selector})` : ''}`).join('\n'))}
          >
            Explain with AI
          </button>
        ) : null}
        <button className="ae-btn subtle !h-7 text-[12px]" onClick={run}>
          Run again
        </button>
      </div>
      {error ? <div className="text-[12px] text-[var(--ae-danger)]">{error}</div> : null}
      {issues && issues.length === 0 ? <Empty icon={<Accessibility size={20} />} title="No issues found by the basic checks" /> : null}
      {issues?.map((issue, i) => (
        <div key={i} className="py-2 border-b border-[var(--ae-border)] text-[12px]">
          <div className="flex items-center gap-2">
            <span
              className="px-1.5 rounded text-[10px] uppercase"
              style={{ background: issue.severity === 'error' ? 'var(--ae-danger)' : 'var(--ae-warning)', color: '#111' }}
            >
              {issue.severity}
            </span>
            <span className="font-medium">{issue.rule}</span>
          </div>
          <div className="mt-1">{issue.message}</div>
          {issue.selector ? <code className="text-[11px] text-muted break-all select-text">{issue.selector}</code> : null}
        </div>
      ))}
      <p className="text-[11px] text-muted mt-3">These are quick automated checks. They do not replace a full accessibility audit.</p>
    </div>
  );
}

const cssKeys = new Map<string, string>();

function CssTab({ tabId }: { tabId: string }) {
  const [css, setCss] = useState('');
  const [applied, setApplied] = useState(cssKeys.has(tabId));
  const apply = async () => {
    const old = cssKeys.get(tabId);
    if (old) await call('dev:removeCss', tabId, old).catch(() => undefined);
    if (!css.trim()) {
      cssKeys.delete(tabId);
      setApplied(false);
      return;
    }
    try {
      cssKeys.set(tabId, await call('dev:insertCss', tabId, css));
      setApplied(true);
    } catch (e) {
      useUi.getState().notify('error', errorText(e));
    }
  };
  const remove = async () => {
    const old = cssKeys.get(tabId);
    if (old) await call('dev:removeCss', tabId, old).catch(() => undefined);
    cssKeys.delete(tabId);
    setApplied(false);
  };
  return (
    <div className="px-3 pb-3 flex flex-col gap-2 h-full">
      <p className="text-[11px] text-muted">CSS is added to this page until you remove it or reload the page. Nothing is saved to the site.</p>
      <textarea
        className="ae-input !h-auto min-h-[220px] font-mono !text-[12px] py-2"
        spellCheck={false}
        value={css}
        onChange={(e) => setCss(e.target.value)}
        placeholder={'body {\n  outline: 2px solid red;\n}'}
        aria-label="Temporary CSS"
      />
      <div className="flex gap-2">
        <button className="ae-btn primary !h-8" onClick={() => void apply()}>
          Apply
        </button>
        <button className="ae-btn subtle !h-8" disabled={!applied} onClick={() => void remove()}>
          Remove
        </button>
      </div>
    </div>
  );
}

function ViewportTab({ tabId }: { tabId: string }) {
  const tab = useCore((s) => s.snapshot?.tabs.find((t) => t.id === tabId));
  const [custom, setCustom] = useState({ width: 390, height: 844, scale: 2, mobile: true });
  const [fit, setFit] = useState(true);
  const emulate = (config: { width: number; height: number; scale: number; mobile: boolean } | null) =>
    void call('dev:emulate', tabId, config ? { ...config, fit } : null).catch((e) => useUi.getState().notify('error', errorText(e)));
  return (
    <div className="px-3 pb-3 flex flex-col gap-2">
      <div className="text-[12px] text-muted">
        {tab?.emulation
          ? `Emulating ${tab.emulation.width}×${tab.emulation.height} @${tab.emulation.scale}x${tab.emulation.mobile ? ', mobile' : ''}${tab.emulation.zoom && tab.emulation.zoom < 1 ? `, shown at ${Math.round(tab.emulation.zoom * 100)}%` : ''}`
          : 'No emulation'}
      </div>
      <label className="flex items-center gap-1.5 text-[12px]">
        <input type="checkbox" checked={fit} onChange={(e) => setFit(e.target.checked)} /> Shrink to fit the window (responsive design mode)
      </label>
      <div className="grid grid-cols-2 gap-1.5">
        {DEVICE_PRESETS.map((d) => (
          <button key={d.name} className="ae-btn subtle !justify-start text-[12px]" onClick={() => emulate(d)}>
            {d.mobile ? <Smartphone size={14} /> : <Monitor size={14} />}
            <span className="truncate-1">
              {d.name} <span className="text-muted">{d.width}×{d.height}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="flex items-end gap-1.5 mt-2">
        {(['width', 'height'] as const).map((k) => (
          <label key={k} className="flex flex-col gap-1 text-[11px] text-muted">
            {k}
            <input
              type="number"
              className="ae-input !h-7 w-20"
              value={custom[k]}
              min={100}
              max={4000}
              onChange={(e) => setCustom({ ...custom, [k]: Number(e.target.value) })}
            />
          </label>
        ))}
        <label className="flex flex-col gap-1 text-[11px] text-muted">
          scale
          <input type="number" step={0.25} min={0.5} max={4} className="ae-input !h-7 w-16" value={custom.scale} onChange={(e) => setCustom({ ...custom, scale: Number(e.target.value) })} />
        </label>
        <label className="flex items-center gap-1 text-[11px] text-muted pb-1.5">
          <input type="checkbox" checked={custom.mobile} onChange={(e) => setCustom({ ...custom, mobile: e.target.checked })} /> mobile
        </label>
      </div>
      <div className="flex gap-2">
        <button className="ae-btn primary !h-8" onClick={() => emulate(custom)}>
          Apply size
        </button>
        <button className="ae-btn subtle !h-8" onClick={() => emulate(null)}>
          Reset
        </button>
      </div>
      <SideBySideSection tabId={tabId} />
    </div>
  );
}

interface EyeDropperLike {
  open: () => Promise<{ sRGBHex: string }>;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHsl([r, g, b]: [number, number, number]): string {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === rn ? (gn - bn) / d + (gn < bn ? 6 : 0) : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
    h /= 6;
  }
  return `hsl(${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`;
}

function ToolsTab({ tabId }: { tabId: string }) {
  const [color, setColor] = useState<string | null>(null);
  const [grad, setGrad] = useState({ a: '#7c9cff', b: '#ff7ce5', angle: 135, type: 'linear' as 'linear' | 'radial' });
  const [json, setJson] = useState('');
  const [jsonOut, setJsonOut] = useState<{ ok: boolean; text: string } | null>(null);
  const [shot, setShot] = useState<{ path: string; dataUrl: string } | null>(null);
  const gradientCss = grad.type === 'linear' ? `linear-gradient(${grad.angle}deg, ${grad.a}, ${grad.b})` : `radial-gradient(circle, ${grad.a}, ${grad.b})`;

  const pick = async () => {
    const Ctor = (window as unknown as { EyeDropper?: new () => EyeDropperLike }).EyeDropper;
    if (!Ctor) {
      useUi.getState().notify('warning', 'The colour picker is not available on this system.');
      return;
    }
    try {
      const result = await new Ctor().open();
      setColor(result.sRGBHex);
    } catch {
      /* cancelled with Esc */
    }
  };

  const formatJson = (text: string, indent: number) => {
    try {
      setJsonOut({ ok: true, text: JSON.stringify(JSON.parse(text), null, indent) });
    } catch (e) {
      setJsonOut({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <div className="px-3 pb-3 flex flex-col gap-4 text-[12px]">
      <section>
        <div className="font-medium mb-1.5 flex items-center gap-1.5">
          <Pipette size={14} /> Colour picker
        </div>
        <div className="flex items-center gap-2">
          <button className="ae-btn subtle !h-8" onClick={() => void pick()}>
            Pick a colour
          </button>
          {color ? (
            <>
              <span className="w-7 h-7 rounded-md border border-[var(--ae-border)]" style={{ background: color }} />
              <div className="flex flex-col">
                {[color, `rgb(${hexToRgb(color).join(', ')})`, rgbToHsl(hexToRgb(color))].map((v) => (
                  <button key={v} className="text-left hover:underline font-mono" onClick={() => copy(v)}>
                    {v}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <span className="text-muted">Click, then click anywhere on screen.</span>
          )}
        </div>
      </section>

      <PaletteSection tabId={tabId} />
      <ContrastSection />

      <section>
        <div className="font-medium mb-1.5 flex items-center gap-1.5">
          <Palette size={14} /> Gradient generator
        </div>
        <div className="h-16 rounded-[var(--ae-radius-sm)] mb-2" style={{ background: gradientCss }} />
        <div className="flex items-center gap-2 flex-wrap">
          <input type="color" value={grad.a} onChange={(e) => setGrad({ ...grad, a: e.target.value })} aria-label="First colour" />
          <input type="color" value={grad.b} onChange={(e) => setGrad({ ...grad, b: e.target.value })} aria-label="Second colour" />
          <select className="ae-input !h-7 !w-auto" value={grad.type} onChange={(e) => setGrad({ ...grad, type: e.target.value as 'linear' | 'radial' })}>
            <option value="linear">Linear</option>
            <option value="radial">Radial</option>
          </select>
          {grad.type === 'linear' ? (
            <input type="range" className="ae-range flex-1" min={0} max={360} value={grad.angle} onChange={(e) => setGrad({ ...grad, angle: Number(e.target.value) })} aria-label="Angle" />
          ) : null}
        </div>
        <button className="mt-1.5 font-mono text-left hover:underline break-all" onClick={() => copy(`background: ${gradientCss};`)}>
          background: {gradientCss};
        </button>
      </section>

      <section>
        <div className="font-medium mb-1.5 flex items-center gap-1.5">
          <Braces size={14} /> JSON formatter
        </div>
        <textarea
          className="ae-input !h-auto min-h-[90px] font-mono !text-[11px] py-2"
          spellCheck={false}
          value={json}
          onChange={(e) => setJson(e.target.value)}
          placeholder='{"paste": "JSON here"}'
          aria-label="JSON input"
        />
        <div className="flex gap-2 mt-1.5">
          <button className="ae-btn subtle !h-7" onClick={() => formatJson(json, 2)}>
            Format
          </button>
          <button className="ae-btn subtle !h-7" onClick={() => formatJson(json, 0)}>
            Minify
          </button>
          <button
            className="ae-btn subtle !h-7"
            onClick={async () => {
              try {
                const page = await call('dev:pageText', tabId);
                setJson(page.text);
                formatJson(page.text, 2);
              } catch (e) {
                useUi.getState().notify('error', errorText(e));
              }
            }}
          >
            From page
          </button>
        </div>
        {jsonOut ? (
          <div className="mt-1.5 relative">
            <pre className={`max-h-56 overflow-auto p-2 rounded-md bg-[var(--ae-raised)] text-[11px] select-text ${jsonOut.ok ? '' : 'text-[var(--ae-danger)]'}`}>{jsonOut.text}</pre>
            {jsonOut.ok ? (
              <button className="ae-icon-btn !w-6 !h-6 absolute top-1 right-1" aria-label="Copy JSON" onClick={() => copy(jsonOut.text)}>
                <Copy size={12} />
              </button>
            ) : null}
          </div>
        ) : null}
      </section>

      <section>
        <div className="font-medium mb-1.5 flex items-center gap-1.5">
          <Camera size={14} /> Screenshot
        </div>
        <div className="flex gap-2">
          {[false, true].map((full) => (
            <button
              key={String(full)}
              className="ae-btn subtle !h-8"
              onClick={async () => {
                try {
                  const result = await call('tab:screenshot', tabId, full);
                  if (result) setShot(result);
                } catch (e) {
                  useUi.getState().notify('error', errorText(e));
                }
              }}
            >
              {full ? 'Full page' : 'Visible area'}
            </button>
          ))}
        </div>
        {shot ? (
          <div className="mt-2">
            <img src={shot.dataUrl} alt="Screenshot preview" className="rounded-md border border-[var(--ae-border)] max-h-40" />
            <div className="text-[11px] text-muted mt-1 break-all">Saved to {shot.path}</div>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function ProjectsTab() {
  const settings = useCore((s) => s.settings);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('http://localhost:5173');
  if (!settings) return null;
  const projects = settings.developer.projects;
  const save = (next: typeof projects) => void useCore.getState().replaceSection('developer', { ...settings.developer, projects: next });
  return (
    <div className="px-3 pb-3 flex flex-col gap-2 text-[12px]">
      {projects.length === 0 ? <Empty icon={<FolderGit2 size={20} />} title="No local projects yet" /> : null}
      {projects.map((p) => (
        <div key={p.id} className="flex items-center gap-2 py-1.5 border-b border-[var(--ae-border)]">
          <button className="flex-1 text-left min-w-0" onClick={() => void call('tab:create', { url: p.url, activate: true })}>
            <div className="truncate-1">{p.name}</div>
            <div className="text-muted truncate-1">{p.url}</div>
          </button>
          <button className="ae-icon-btn !w-7 !h-7" aria-label={`Remove ${p.name}`} onClick={() => save(projects.filter((x) => x.id !== p.id))}>
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <div className="flex flex-col gap-1.5 mt-1">
        <input className="ae-input !h-8" placeholder="Project name" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="ae-input !h-8" placeholder="http://localhost:3000" value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} />
        <button
          className="ae-btn primary !h-8 self-start"
          disabled={!url.trim()}
          onClick={() => {
            const normalized = normalizeInput(url.trim());
            if (!isLocalDevUrl(normalized)) {
              useUi.getState().notify('warning', 'Use a localhost, 127.0.0.1 or .local address for a local project.');
              return;
            }
            save([...projects, { id: Math.random().toString(36).slice(2, 10), name: name.trim() || new URL(normalized).host, url: normalized }]);
            setName('');
          }}
        >
          <Plus size={14} /> Add project
        </button>
      </div>
    </div>
  );
}

export function DevPanel() {
  const tab = useTargetTab();
  const [view, setView] = useState<DevTab>('info');
  const tabs = useMemo(
    () =>
      [
        ['info', 'Page', Info],
        ['a11y', 'A11y', Accessibility],
        ['console', 'Console', SquareTerminal],
        ['perf', 'Speed', Gauge],
        ['css', 'CSS', Code2],
        ['viewport', 'Viewport', Smartphone],
        ['compare', 'Compare', Diff],
        ['tools', 'Tools', Palette],
        ['projects', 'Local', FolderGit2],
      ] as const,
    [],
  );
  const webPage = tab && /^(https?|file):/.test(tab.url) && !tab.sleeping && !tab.crashed;
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-2 px-3 h-11 shrink-0">
        <Code2 size={16} className="text-[var(--ae-accent)]" />
        <span className="font-medium text-[13px] flex-1">Dev Studio</span>
        <button className="ae-btn subtle !h-7 text-[12px]" disabled={!tab} title="Network requests, sources and profiling" onClick={() => tab && void call('tab:devtools', tab.id)}>
          DevTools
        </button>
        <button className="ae-icon-btn !w-7 !h-7" aria-label="Close developer panel" onClick={() => useUi.getState().set({ sidePanel: null })}>
          <X size={15} />
        </button>
      </div>
      <div className="flex gap-0.5 px-2 pb-2 shrink-0 flex-wrap" role="tablist">
        {tabs.map(([id, label, Icon]) => (
          <button key={id} role="tab" aria-selected={view === id} className={`ae-btn !h-7 !px-2 text-[11px] ${view === id ? 'primary' : 'subtle'}`} onClick={() => setView(id)}>
            <Icon size={13} /> {label}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto">
        {view === 'projects' ? (
          <ProjectsTab />
        ) : view === 'tools' && tab ? (
          <ToolsTab tabId={tab.id} key={tab.id} />
        ) : !webPage || !tab ? (
          <Empty icon={<Code2 size={20} />} title="Open a web page to inspect it" />
        ) : view === 'info' ? (
          <InfoTab tabId={tab.id} key={`${tab.id}:${tab.url}`} />
        ) : view === 'a11y' ? (
          <A11yTab tabId={tab.id} key={`${tab.id}:${tab.url}`} />
        ) : view === 'console' ? (
          <ConsoleTab tabId={tab.id} key={tab.id} />
        ) : view === 'perf' ? (
          <PerformanceTab tabId={tab.id} key={`${tab.id}:${tab.url}`} />
        ) : view === 'compare' ? (
          <CompareTab tabId={tab.id} key={tab.id} />
        ) : view === 'css' ? (
          <CssTab tabId={tab.id} key={tab.id} />
        ) : (
          <ViewportTab tabId={tab.id} />
        )}
      </div>
    </div>
  );
}
