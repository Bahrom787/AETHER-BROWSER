/**
 * aether://reader — reader mode. Shows the article that the main process extracted (or saved)
 * as React elements built from an allow-list of tags; no page HTML is inserted. Typography,
 * theme, table of contents, search, notes, offline saving and the assistant's summary and
 * translation all work on that structure.
 */
import {
  ArrowLeft,
  BookMarked,
  BookOpen,
  Bookmark,
  Bot,
  Download,
  ExternalLink,
  List,
  Maximize2,
  Minimize2,
  NotebookPen,
  Search,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AiActionId } from '@shared/ai-actions';
import type { UiMode } from '@shared/fullscreen';
import type { ReaderArticle, ReaderArticleSummary, ReaderFont, ReaderNode, ReaderTheme } from '@shared/reader';
import { hostOf } from '@shared/url';
import { call } from '@common/api';
import { useCore } from '@common/store';
import { Empty } from '@common/ui';

const THEMES: Record<Exclude<ReaderTheme, 'auto'>, { bg: string; fg: string; muted: string; link: string; panel: string; border: string; mark: string }> = {
  light: { bg: '#fbfbf9', fg: '#1d2127', muted: '#5f6670', link: '#2458c6', panel: '#ffffff', border: '#e3e3df', mark: '#ffe27a' },
  dark: { bg: '#15171c', fg: '#dadde3', muted: '#9097a3', link: '#8fb1ff', panel: '#1d2027', border: '#2c3038', mark: '#7a6114' },
  sepia: { bg: '#f4ecd8', fg: '#3f3122', muted: '#7a6650', link: '#8a4b12', panel: '#faf4e6', border: '#e2d5b8', mark: '#f2c14e' },
};

const FONTS: Record<ReaderFont, string> = {
  serif: "Charter, 'Iowan Old Style', Georgia, Cambria, 'Times New Roman', serif",
  sans: "'Segoe UI', system-ui, -apple-system, Roboto, 'Helvetica Neue', Arial, sans-serif",
  mono: "'JetBrains Mono', 'Cascadia Code', Menlo, Consolas, monospace",
};

function errorText(e: unknown): string {
  return e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e);
}

function openLink(e: React.MouseEvent, href: string) {
  e.preventDefault();
  void call('tab:create', { url: href, activate: !(e.ctrlKey || e.metaKey || e.button === 1) });
}

function render(nodes: ReaderNode[] | undefined, key = ''): ReactNode[] {
  return (nodes ?? []).map((n, i) => {
    const k = `${key}.${i}`;
    if (typeof n === 'string') return <Fragment key={k}>{n}</Fragment>;
    const kids = render(n.c, k);
    switch (n.t) {
      case 'a':
        return (
          <a key={k} href={n.href} rel="noreferrer noopener" onClick={(e) => openLink(e, n.href!)} onAuxClick={(e) => openLink(e, n.href!)}>
            {kids}
          </a>
        );
      case 'img':
        return <img key={k} src={n.src} alt={n.alt ?? ''} loading="lazy" referrerPolicy="no-referrer" />;
      case 'br':
        return <br key={k} />;
      case 'hr':
        return <hr key={k} />;
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6': {
        const H = n.t;
        return (
          <H key={k} id={n.id}>
            {kids}
          </H>
        );
      }
      case 'table':
        return (
          <div key={k} className="reader-table">
            <table>{kids}</table>
          </div>
        );
      default: {
        const Tag = n.t;
        return <Tag key={k}>{kids}</Tag>;
      }
    }
  });
}

/** Highlights every match with the CSS Custom Highlight API and returns their ranges. */
function highlight(root: HTMLElement | null, query: string): Range[] {
  CSS.highlights?.delete('reader-search');
  CSS.highlights?.delete('reader-current');
  if (!root || query.trim().length < 2) return [];
  const needle = query.toLowerCase();
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node && ranges.length < 2000; node = walker.nextNode()) {
    const text = (node.nodeValue ?? '').toLowerCase();
    for (let at = text.indexOf(needle); at >= 0 && ranges.length < 2000; at = text.indexOf(needle, at + needle.length)) {
      const r = document.createRange();
      r.setStart(node, at);
      r.setEnd(node, at + needle.length);
      ranges.push(r);
    }
  }
  if (ranges.length && typeof Highlight !== 'undefined') CSS.highlights.set('reader-search', new Highlight(...ranges));
  return ranges;
}

function ReadingList() {
  const [items, setItems] = useState<ReaderArticleSummary[] | null>(null);
  const load = useCallback(() => void call('reader:list').then(setItems), []);
  useEffect(load, [load]);
  useEffect(() => {
    document.title = 'Reading list';
  }, []);
  return (
    <div className="max-w-3xl mx-auto px-8 py-10">
      <h1 className="text-2xl font-semibold mb-1 flex items-center gap-2">
        <BookMarked size={24} /> Reading list
      </h1>
      <p className="text-sm text-muted mb-5">Articles you saved in reader mode. They open without a connection. Notes are kept with them.</p>
      {items && items.length === 0 ? (
        <Empty icon={<BookOpen size={24} />} title="Nothing saved yet">
          Open an article, press the reader button in the address bar (or Ctrl+Alt+R), then Save offline.
        </Empty>
      ) : null}
      <div className="flex flex-col gap-2" data-testid="reading-list">
        {items?.map((a) => (
          <div key={a.id} className="glass rim ae-card p-3 flex items-start gap-3">
            <button className="flex-1 min-w-0 text-left" onClick={() => location.assign(`?id=${encodeURIComponent(a.id)}`)}>
              <div className="font-medium truncate-1">{a.title}</div>
              <div className="text-xs text-muted">
                {a.siteName ?? hostOf(a.url)} · {a.minutes} min · saved {new Date(a.savedAt).toLocaleDateString()}
                {a.hasNotes ? ' · notes' : ''}
              </div>
              {a.excerpt ? <div className="text-sm text-muted line-clamp-2 mt-1">{a.excerpt}</div> : null}
            </button>
            <button className="ae-icon-btn" aria-label={`Remove ${a.title}`} onClick={() => void call('reader:delete', a.id).then(load)}>
              <Trash2 size={15} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Reader() {
  const id = new URLSearchParams(location.search).get('id');
  const settings = useCore((s) => s.settings);
  const systemDark = useCore((s) => s.systemDark);
  const uiMode = settings?.fullscreen.mode;
  const [article, setArticle] = useState<ReaderArticle | null | undefined>(undefined);
  const [panel, setPanel] = useState<'toc' | 'notes' | 'type' | null>(null);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<Range[]>([]);
  const [current, setCurrent] = useState(0);
  const [notes, setNotes] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const body = useRef<HTMLElement>(null);
  const notesTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!id) return;
    call('reader:get', id).then(
      (a) => {
        setArticle(a);
        setNotes(a?.notes ?? '');
        if (a) document.title = a.title;
      },
      () => setArticle(null),
    );
  }, [id]);

  const prefs = settings?.reader ?? { theme: 'auto' as const, font: 'serif' as const, fontSize: 19, lineHeight: 1.65, width: 700 };
  const themeId = prefs.theme === 'auto' ? (systemDark ? 'dark' : 'light') : prefs.theme;
  const colors = THEMES[themeId];
  const setPref = (patch: Partial<typeof prefs>) => void call('settings:update', { reader: patch });

  useEffect(() => {
    const ranges = highlight(body.current, query);
    setMatches(ranges);
    setCurrent(0);
  }, [query, article]);
  useEffect(() => {
    const r = matches[current];
    CSS.highlights?.delete('reader-current');
    if (!r) return;
    if (typeof Highlight !== 'undefined') CSS.highlights.set('reader-current', new Highlight(r));
    r.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [matches, current]);

  const style = useMemo(
    () =>
      ({
        '--r-bg': colors.bg,
        '--r-fg': colors.fg,
        '--r-muted': colors.muted,
        '--r-link': colors.link,
        '--r-panel': colors.panel,
        '--r-border': colors.border,
        '--r-mark': colors.mark,
        '--r-font': FONTS[prefs.font],
        '--r-size': `${prefs.fontSize}px`,
        '--r-line': String(prefs.lineHeight),
        '--r-width': `${prefs.width}px`,
      }) as React.CSSProperties,
    [colors, prefs.font, prefs.fontSize, prefs.lineHeight, prefs.width],
  );

  if (!id) return <ReadingList />;
  if (article === undefined) return <div className="reader-root" style={style} />;
  if (article === null)
    return (
      <div className="max-w-xl mx-auto px-8 py-16">
        <Empty icon={<BookOpen size={24} />} title="This article is no longer open">
          Articles you did not save are kept only while the browser runs. Go back to the page and open reader mode again.
          <div className="mt-3">
            <a className="ae-btn subtle" href="aether://reader/">
              Reading list
            </a>
          </div>
        </Empty>
      </div>
    );

  const save = (saved: boolean) =>
    call('reader:setSaved', article.id, saved).then(
      (a) => {
        setArticle({ ...a, notes });
        setMessage(saved ? 'Saved for offline reading.' : 'Removed from the reading list.');
      },
      (e) => setMessage(errorText(e)),
    );
  const editNotes = (value: string) => {
    setNotes(value);
    if (notesTimer.current) clearTimeout(notesTimer.current);
    notesTimer.current = setTimeout(() => void call('reader:setNotes', article.id, value), 500);
  };
  const ask = (action: AiActionId) => {
    setAiOpen(false);
    void call('reader:ask', article.id, action).catch((e) => setMessage(errorText(e)));
  };
  const focused = uiMode === 'immersive' || uiMode === 'pure';
  const step = (d: number) => matches.length && setCurrent((c) => (c + d + matches.length) % matches.length);

  return (
    <div className="reader-root" style={style} lang={article.lang ?? undefined}>
      <header className="reader-bar" role="toolbar" aria-label="Reader">
        <button className="reader-btn" title="Original page" aria-label="Original page" onClick={() => void call('tab:navigate', null, article.url)}>
          <ArrowLeft size={16} />
        </button>
        <button className={`reader-btn ${panel === 'toc' ? 'on' : ''}`} aria-label="Contents" title="Contents" disabled={!article.headings.length} onClick={() => setPanel(panel === 'toc' ? null : 'toc')}>
          <List size={16} />
        </button>
        <div className="reader-search">
          <Search size={14} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') step(e.shiftKey ? -1 : 1);
              if (e.key === 'Escape') setQuery('');
            }}
            placeholder="Search in article"
            aria-label="Search in article"
          />
          {query.trim().length >= 2 ? <span className="reader-count">{matches.length ? `${current + 1}/${matches.length}` : '0'}</span> : null}
        </div>
        <span className="flex-1" />
        <button className={`reader-btn ${panel === 'type' ? 'on' : ''}`} aria-label="Text and colours" title="Text and colours" onClick={() => setPanel(panel === 'type' ? null : 'type')}>
          <Type size={16} />
        </button>
        <button className={`reader-btn ${panel === 'notes' ? 'on' : ''}`} aria-label="Notes" title="Notes" onClick={() => setPanel(panel === 'notes' ? null : 'notes')}>
          <NotebookPen size={16} />
        </button>
        <div className="relative">
          <button className={`reader-btn ${aiOpen ? 'on' : ''}`} aria-label="Ask AI" title="Summary or translation with your AI connection" onClick={() => setAiOpen(!aiOpen)}>
            <Bot size={16} />
          </button>
          {aiOpen ? (
            <div className="reader-menu" role="menu">
              {(
                [
                  ['article-summarize', 'Summarize'],
                  ['article-key-ideas', 'Key ideas'],
                  ['translate-ru', 'Translate into Russian'],
                  ['translate-en', 'Translate into English'],
                  ['translate-uz', 'Translate into Uzbek'],
                  ['ask', 'Ask about the article'],
                ] as const
              ).map(([action, label]) => (
                <button key={action} role="menuitem" onClick={() => ask(action)}>
                  {label}
                </button>
              ))}
              <div className="reader-menu-note">Opens the assistant with the article attached. Nothing is sent until you press Send.</div>
            </div>
          ) : null}
        </div>
        <button
          className="reader-btn"
          aria-label="Bookmark"
          title="Bookmark the original page"
          onClick={() =>
            void call('bookmarks:add', { parentId: null, title: article.title, url: article.url, type: 'bookmark' }).then(
              () => setMessage('Bookmarked.'),
              (e) => setMessage(errorText(e)),
            )
          }
        >
          <Bookmark size={16} />
        </button>
        <button
          className={`reader-btn wide ${article.saved ? 'on' : ''}`}
          disabled={article.noArchive && !article.saved}
          title={article.noArchive ? 'This site asks browsers not to keep copies of its pages.' : 'Keep a copy to read without a connection'}
          onClick={() => void save(!article.saved)}
        >
          <Download size={15} /> {article.saved ? 'Saved' : 'Save offline'}
        </button>
        <button className="reader-btn" aria-label={focused ? 'Show the interface' : 'Focus'} title={focused ? 'Show the interface' : 'Focus: hide the interface'} onClick={() => {
            if (focused) {
              void call('ui:setMode', (sessionStorage.getItem('reader.prevMode') as UiMode | null) ?? 'standard');
            } else {
              sessionStorage.setItem('reader.prevMode', uiMode ?? 'standard');
              void call('ui:setMode', 'immersive');
            }
          }}>
          {focused ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
        <a className="reader-btn" href="aether://reader/" title="Reading list" aria-label="Reading list">
          <BookMarked size={16} />
        </a>
      </header>
      {message ? (
        <div className="reader-toast" role="status">
          {message}
          <button aria-label="Dismiss" onClick={() => setMessage(null)}>
            <X size={13} />
          </button>
        </div>
      ) : null}
      {panel ? (
        <aside className="reader-panel" aria-label={panel === 'toc' ? 'Contents' : panel === 'notes' ? 'Notes' : 'Text and colours'}>
          {panel === 'toc' ? (
            <nav data-testid="reader-toc">
              {article.headings.map((h) => (
                <a
                  key={h.id}
                  href={`#${h.id}`}
                  style={{ paddingLeft: `${(h.level - 1) * 10}px` }}
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById(h.id)?.scrollIntoView({ behavior: 'smooth' });
                  }}
                >
                  {h.text}
                </a>
              ))}
            </nav>
          ) : panel === 'notes' ? (
            <div className="flex flex-col gap-2 h-full">
              <textarea value={notes} onChange={(e) => editNotes(e.target.value)} placeholder="Your notes on this article" aria-label="Notes" spellCheck />
              <span className="text-xs" style={{ color: 'var(--r-muted)' }}>
                {article.saved ? 'Saved with the article.' : 'Kept while the browser runs. Save the article to keep them.'}
              </span>
            </div>
          ) : (
            <div className="flex flex-col gap-3 text-sm">
              <div className="flex gap-1.5" role="radiogroup" aria-label="Reader theme">
                {(['auto', 'light', 'sepia', 'dark'] as const).map((t) => (
                  <button key={t} role="radio" aria-checked={prefs.theme === t} className={`reader-chip ${prefs.theme === t ? 'on' : ''}`} onClick={() => setPref({ theme: t })}>
                    {t === 'auto' ? 'Auto' : t[0]!.toUpperCase() + t.slice(1)}
                  </button>
                ))}
              </div>
              <div className="flex gap-1.5" role="radiogroup" aria-label="Font">
                {(['serif', 'sans', 'mono'] as const).map((f) => (
                  <button key={f} role="radio" aria-checked={prefs.font === f} className={`reader-chip ${prefs.font === f ? 'on' : ''}`} style={{ fontFamily: FONTS[f] }} onClick={() => setPref({ font: f })}>
                    {f === 'serif' ? 'Serif' : f === 'sans' ? 'Sans' : 'Mono'}
                  </button>
                ))}
              </div>
              {(
                [
                  ['Text size', 'fontSize', 13, 32, 1, 'px'],
                  ['Line height', 'lineHeight', 1.2, 2.4, 0.05, ''],
                  ['Text width', 'width', 420, 1200, 20, 'px'],
                ] as const
              ).map(([label, key, min, max, stepBy, unit]) => (
                <label key={key} className="flex flex-col gap-1">
                  <span className="flex justify-between">
                    {label}
                    <span style={{ color: 'var(--r-muted)' }}>
                      {key === 'lineHeight' ? prefs[key].toFixed(2) : prefs[key]}
                      {unit}
                    </span>
                  </span>
                  <input type="range" min={min} max={max} step={stepBy} value={prefs[key]} onChange={(e) => setPref({ [key]: Number(e.target.value) })} aria-label={label} />
                </label>
              ))}
            </div>
          )}
        </aside>
      ) : null}
      <main className="reader-main" dir={article.dir ?? undefined}>
        <div className="reader-meta">
          <a href={article.url} onClick={(e) => openLink(e, article.url)} rel="noreferrer noopener">
            {article.siteName ?? hostOf(article.url)} <ExternalLink size={12} className="inline" />
          </a>
          {' · '}
          {article.minutes} min read
        </div>
        <h1 className="reader-title">{article.title}</h1>
        {article.byline ? <div className="reader-byline">{article.byline}</div> : null}
        <article ref={body} className="reader-body" data-testid="reader-body">
          {render(article.content)}
        </article>
        <footer className="reader-foot">
          Shown in reader mode from{' '}
          <a href={article.url} onClick={(e) => openLink(e, article.url)} rel="noreferrer noopener">
            {hostOf(article.url)}
          </a>
          . The content belongs to its authors and publisher.
        </footer>
      </main>
    </div>
  );
}
