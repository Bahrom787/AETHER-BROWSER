import { Puzzle, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ExtensionInfo } from '@shared/types';
import { call } from '@common/api';
import { Empty, Section } from '@common/ui';
import { PageHeader, errorText } from '../Shell';

export default function Extensions() {
  const [list, setList] = useState<ExtensionInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const reload = () => void call('ext:list').then(setList);
  useEffect(reload, []);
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
        popups usually work: open a popup from the extensions panel (Ctrl+Shift+X, or ⌘⇧X on a Mac), which also works in Immersive and Pure modes.
        Extensions that rely on context menus, notifications, side panels, identity, or other missing <code>chrome.*</code> APIs may not work. Installing from
        the Chrome Web Store is not supported.
      </div>
      {error ? <div className="mb-3 text-sm text-[var(--ae-danger)]">{error}</div> : null}
      <Section title="Loaded extensions">
        {list.length === 0 ? <Empty icon={<Puzzle size={22} />} title="No extensions loaded" /> : null}
        {list.map((x) => (
          <div key={x.id} className="flex items-center gap-3 py-3 border-b border-ae-border last:border-0">
            <Puzzle size={18} className="text-muted" />
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium">
                {x.name} <span className="text-muted font-normal">{x.version}</span>
              </div>
              <div className="text-xs text-muted truncate-1">
                Manifest v{x.manifestVersion} · {x.path}
              </div>
            </div>
            <button className="ae-icon-btn" aria-label={`Remove ${x.name}`} onClick={() => void call('ext:remove', x.id).then(reload)}>
              <Trash2 />
            </button>
          </div>
        ))}
      </Section>
    </div>
  );
}
