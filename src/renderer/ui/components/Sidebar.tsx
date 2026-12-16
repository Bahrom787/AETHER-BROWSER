/**
 * Sidebar: vertical tabs plus the workspace switcher. Dropping a tab on a workspace moves it.
 */
import { Plus, Settings2 } from 'lucide-react';
import { useState } from 'react';
import { call } from '@common/api';
import { NamedIcon } from '@common/Icon';
import { useSnapshot } from '../hooks';
import { TabList, draggedTabId } from './Tabs';

export function WorkspaceSwitcher({ vertical }: { vertical: boolean }) {
  const snapshot = useSnapshot();
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  if (!snapshot) return null;
  const workspaces = [...snapshot.workspaces].sort((a, b) => a.order - b.order);
  return (
    <div className={`flex ${vertical ? 'flex-col' : 'flex-row flex-wrap'} items-center gap-1 no-drag`}>
      {workspaces.map((w) => {
        const active = w.id === snapshot.activeWorkspaceId;
        const count = snapshot.tabs.filter((t) => t.workspaceId === w.id).length;
        return (
          <button
            key={w.id}
            className={`ae-icon-btn relative ${active ? 'active' : ''}`}
            title={`${w.name} · ${count} tab${count === 1 ? '' : 's'}`}
            aria-label={`Workspace ${w.name}`}
            aria-pressed={active}
            onClick={() => void call('workspace:activate', w.id)}
            onDragOver={(e) => {
              e.preventDefault();
              setDropTarget(w.id);
            }}
            onDragLeave={() => setDropTarget(null)}
            onDrop={(e) => {
              const id = draggedTabId(e);
              setDropTarget(null);
              if (id) void call('tab:move', id, 100_000, w.id);
            }}
            style={{ color: active ? w.color : undefined, outline: dropTarget === w.id ? `2px solid ${w.color}` : undefined }}
          >
            <NamedIcon name={w.icon} size={16} />
            {active ? <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-3 h-[3px] rounded-full" style={{ background: w.color }} /> : null}
          </button>
        );
      })}
      <button
        className="ae-icon-btn text-muted"
        aria-label="New workspace"
        title="New workspace"
        onClick={async () => {
          const id = await call('workspace:create', { name: `Workspace ${workspaces.length + 1}`, icon: 'layers', color: '#a78bfa' });
          await call('workspace:activate', id);
        }}
      >
        <Plus />
      </button>
    </div>
  );
}

export function Sidebar({ iconsOnly }: { iconsOnly: boolean }) {
  const snapshot = useSnapshot();
  const workspace = snapshot?.workspaces.find((w) => w.id === snapshot.activeWorkspaceId);
  return (
    <div className="flex flex-col h-full min-h-0 gap-2">
      {!iconsOnly && workspace ? (
        <div className="flex items-center gap-2 px-2 pt-1 text-[12px] font-semibold">
          <span className="w-2 h-2 rounded-full" style={{ background: workspace.color }} />
          <span className="truncate-1 flex-1">{workspace.name}</span>
          <button className="ae-icon-btn !w-6 !h-6 text-muted no-drag" aria-label="Edit workspaces" title="Edit workspaces" onClick={() => void call('tab:create', { url: 'aether://settings/#workspaces' })}>
            <Settings2 size={14} />
          </button>
        </div>
      ) : null}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-1">
        <TabList shape={iconsOnly ? 'icon' : 'vertical'} />
      </div>
      <div className={`border-t border-ae-border pt-2 px-1 ${iconsOnly ? '' : ''}`}>
        <WorkspaceSwitcher vertical={iconsOnly} />
      </div>
    </div>
  );
}
