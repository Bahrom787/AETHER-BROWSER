import { AlertTriangle, Pin, PinOff, Puzzle, Search, Settings2, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ExtensionInfo } from '@shared/types';
import { call } from '@common/api';
import { Empty, Section } from '@common/ui';
import { PageHeader, errorText } from '../Shell';

function matches(x: ExtensionInfo, q: string): boolean {
  if (!q) return true;
  const hay = `${x.name} ${x.description} ${x.author} ${x.path} ${x.permissions.join(' ')} ${x.hostPermissions.join(' ')}`.toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => hay.includes(word));
}

function ExtensionRow({ x, onChange, onError }: { x: ExtensionInfo; onChange: () => void; onError: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy(false);
      onChange();
    }
  };
  const running = x.enabled && !x.error && Boolean(x.id);
  return (
    <div className="py-3 border-b border-ae-border last:border-0" data-testid="extension-item" data-enabled={x.enabled ? 'true' : 'false'}>
      <div className="flex items-start gap-3">
        {x.icon ? <img src={x.icon} alt="" width={28} height={28} className="shrink-0 rounded mt-0.5" /> : <Puzzle size={24} className="shrink-0 text-muted mt-0.5" />}
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium">
            {x.name} <span className="text-muted font-normal">{x.version}</span>
            {!x.enabled ? <span className="ml-2 text-xs text-muted">Turned off</span> : null}
          </div>
          {x.description ? <div className="text-xs text-muted mt-0.5">{x.description}</div> : null}
          <div className="text-xs text-muted truncate-1 mt-0.5">
            {x.author ? `${x.author} · ` : ''}Manifest v{x.manifestVersion} · {x.path}
          </div>
        </div>
        <label className="flex items-center gap-2 text-xs shrink-0 cursor-pointer mt-1">
          <input
            type="checkbox"
            checked={x.enabled}
            disabled={busy}
            aria-label={`Turn on ${x.name}`}
            onChange={(e) => void run(() => call('ext:setEnabled', x.path, e.target.checked))}
          />
          On
        </label>
        <button
          className={`ae-icon-btn ${x.pinned ? 'active' : ''}`}
          aria-label={x.pinned ? `Unpin ${x.name} from the toolbar` : `Pin ${x.name} to the toolbar`}
          aria-pressed={x.pinned}
          title={x.popup ? (x.pinned ? 'Unpin from the toolbar' : 'Pin to the toolbar') : 'This extension has no popup to open from the toolbar'}
          disabled={busy || !x.popup}
          onClick={() => void run(() => call('ext:setPinned', x.path, !x.pinned))}
        >
          {x.pinned ? <PinOff /> : <Pin />}
        </button>
        {x.options && running ? (
          <button
            className="ae-icon-btn"
            aria-label={`${x.name} options`}
            title="Options (open in the extensions panel)"
            onClick={() => void run(() => call('ext:requestPage', x.id, 'options'))}
          >
            <Settings2 />
          </button>
        ) : null}
        <button
          className="ae-icon-btn"
          aria-label={`Remove ${x.name}`}
          title="Remove from Aether (the folder stays on disk)"
          disabled={busy}
          onClick={() => void run(() => call('ext:remove', x.path))}
        >
          <Trash2 />
        </button>
      </div>
      {x.error ? (
        <div className="mt-2 ml-10 text-xs text-[var(--ae-danger)]" data-testid="extension-error">
          Did not load: {x.error}
        </div>
      ) : null}
      {x.permissions.length || x.hostPermissions.length ? (
        <div className="mt-2 ml-10 text-xs text-muted space-y-0.5">
          {x.permissions.length ? <div>Permissions: {x.permissions.join(', ')}</div> : null}
          {x.hostPermissions.length ? <div>Site access: {x.hostPermissions.join(', ')}</div> : null}
        </div>
      ) : null}
      {x.issues.length ? (
        <ul className="mt-2 ml-10 text-xs space-y-0.5" data-testid="extension-issues">
          {x.issues.map((issue) => (
            <li key={issue} className="flex gap-1.5 text-[var(--ae-warning)]">
              <AlertTriangle size={12} className="shrink-0 mt-0.5" />
              <span>{issue}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export default function Extensions() {
  const [list, setList] = useState<ExtensionInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const reload = () => void call('ext:list').then(setList, (e: unknown) => setError(errorText(e)));
  useEffect(reload, []);
  const shown = useMemo(() => list.filter((x) => matches(x, query.trim())), [list, query]);
  return (
    <div className="max-w-4xl mx-auto px-8 py-10">
      <PageHeader
        title="Extensions"
        icon={<Puzzle size={26} />}
        actions={
          <button
            className="ae-btn primary"
            onClick={async () => {
              setError(null);
              try {
                await call('ext:load');
                reload();
              } catch (e) {
                setError(errorText(e));
              }
            }}
          >
            Load unpacked extension…
          </button>
        }
      />
      <div className="glass rim ae-card p-4 mb-5 text-sm text-muted leading-relaxed">
        Aether runs on Electron, which supports only part of the Chrome extensions API. Unpacked extensions with content scripts, background workers and
        popups usually work: open a popup from the extensions panel (Ctrl+Shift+X, or ⌘⇧X on a Mac) or pin it to the toolbar. The panel also works in
        Immersive and Pure modes. Each extension lists the permissions and manifest keys that Electron does not document as supported, so you can see in
        advance what may not work. Installing from the Chrome Web Store is not supported.
      </div>
      {error ? <div className="mb-3 text-sm text-[var(--ae-danger)]">{error}</div> : null}
      <Section title="Extensions">
        {list.length > 3 ? (
          <label className="flex items-center gap-2 mb-2 ae-input">
            <Search size={14} className="text-muted" />
            <input className="flex-1 bg-transparent outline-none text-sm" placeholder="Search extensions" aria-label="Search extensions" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        ) : null}
        {list.length === 0 ? <Empty icon={<Puzzle size={22} />} title="No extensions loaded" /> : null}
        {list.length > 0 && shown.length === 0 ? <div className="text-sm text-muted py-3">No extension matches “{query}”.</div> : null}
        {shown.map((x) => (
          <ExtensionRow key={x.path} x={x} onChange={reload} onError={setError} />
        ))}
      </Section>
    </div>
  );
}
