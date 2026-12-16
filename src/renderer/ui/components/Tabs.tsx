/**
 * Tab list in three shapes: a horizontal strip, a vertical list for the sidebar, and an
 * icon-only rail. Tabs can be reordered by drag and drop and grouped with coloured groups.
 */
import { ChevronDown, ChevronRight, Loader2, Moon, Plus, Volume2, VolumeX, X, Pin } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useState, type DragEvent } from 'react';
import type { TabGroup, TabState } from '@shared/types';
import { displayUrl } from '@shared/url';
import { call } from '@common/api';
import { Favicon } from '@common/ui';
import { useCore } from '@common/store';
import { motionDuration } from '@common/theme';
import { activeTabOf, splitOf, useSnapshot, workspaceTabs } from '../hooks';

const DRAG_TYPE = 'application/x-aether-tab';

function onDragStartTab(e: DragEvent, tab: TabState) {
  e.dataTransfer.setData(DRAG_TYPE, tab.id);
  e.dataTransfer.setData('text/uri-list', tab.url);
  e.dataTransfer.effectAllowed = 'move';
}

export function draggedTabId(e: DragEvent): string | null {
  return e.dataTransfer.types.includes(DRAG_TYPE) ? e.dataTransfer.getData(DRAG_TYPE) : null;
}

function TabIcon({ tab }: { tab: TabState }) {
  if (tab.loading) return <Loader2 size={15} className="ae-spin text-muted flex-none" />;
  if (tab.sleeping) return <span className="relative flex-none"><Favicon url={tab.favicon} /><Moon size={9} className="absolute -right-1 -bottom-1 text-muted" /></span>;
  return <Favicon url={tab.favicon} />;
}

interface TabItemProps {
  tab: TabState;
  active: boolean;
  inSplit: boolean;
  shape: 'horizontal' | 'vertical' | 'icon';
  group: TabGroup | null;
  onDropTab: (dragged: string, target: TabState, after: boolean) => void;
}

function TabItem({ tab, active, inSplit, shape, group, onDropTab }: TabItemProps) {
  const [dropSide, setDropSide] = useState<'before' | 'after' | null>(null);
  const compact = shape === 'icon' || (shape === 'horizontal' && tab.pinned);
  const title = tab.title || displayUrl(tab.url) || 'New Tab';
  return (
    <div
      role="tab"
      aria-selected={active}
      title={`${title}\n${displayUrl(tab.url)}`}
      draggable
      onDragStart={(e) => onDragStartTab(e, tab)}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        const after = shape === 'horizontal' ? e.clientX > rect.left + rect.width / 2 : e.clientY > rect.top + rect.height / 2;
        setDropSide(after ? 'after' : 'before');
      }}
      onDragLeave={() => setDropSide(null)}
      onDrop={(e) => {
        const id = draggedTabId(e);
        setDropSide(null);
        if (id && id !== tab.id) onDropTab(id, tab, dropSide === 'after');
      }}
      onMouseDown={(e) => {
        if (e.button === 0) void call('tab:activate', tab.id);
      }}
      onAuxClick={(e) => {
        if (e.button === 1) void call('tab:close', tab.id);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        void call('window:tabMenu', tab.id);
      }}
      className={[
        'group relative flex items-center gap-2 no-drag cursor-default transition-colors',
        shape === 'horizontal' ? (compact ? 'px-2.5 justify-center' : 'px-3 min-w-[56px] max-w-[220px] flex-1') : 'px-2.5 w-full',
        shape === 'icon' ? 'justify-center px-0' : '',
        active ? 'bg-[var(--ae-raised)] shadow-sm' : 'hover:bg-[var(--ae-raised)]/60',
        tab.sleeping ? 'opacity-70' : '',
      ].join(' ')}
      style={{
        height: 'var(--ae-tab-h)',
        borderRadius: 'var(--ae-radius-sm)',
        boxShadow: active ? 'inset 0 0 0 1px var(--ae-border)' : undefined,
      }}
    >
      {group ? <span className="absolute left-0.5 top-2 bottom-2 w-[3px] rounded-full" style={{ background: group.color }} /> : null}
      {dropSide ? (
        <span
          className="absolute bg-[var(--ae-accent)] rounded-full"
          style={
            shape === 'horizontal'
              ? { top: 4, bottom: 4, width: 2, [dropSide === 'before' ? 'left' : 'right']: -1 }
              : { left: 6, right: 6, height: 2, [dropSide === 'before' ? 'top' : 'bottom']: -1 }
          }
        />
      ) : null}
      <TabIcon tab={tab} />
      {!compact ? <span className="flex-1 truncate-1 text-[12.5px]">{title}</span> : null}
      {inSplit && !compact ? <span className="text-[10px] px-1 rounded bg-[var(--ae-accent-soft)] text-[var(--ae-accent)]">split</span> : null}
      {(tab.audible || tab.muted) && !compact ? (
        <button
          className="ae-icon-btn !w-5 !h-5"
          aria-label={tab.muted ? 'Unmute tab' : 'Mute tab'}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => void call('tab:mute', tab.id, !tab.muted)}
        >
          {tab.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
        </button>
      ) : null}
      {!compact && !tab.pinned ? (
        <button
          className={`ae-icon-btn !w-5 !h-5 ${active ? 'opacity-80' : 'opacity-0 group-hover:opacity-80'}`}
          aria-label="Close tab"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => void call('tab:close', tab.id)}
        >
          <X size={13} />
        </button>
      ) : null}
      {tab.pinned && shape === 'vertical' ? <Pin size={11} className="text-muted" /> : null}
    </div>
  );
}

function useDropHandler(tabs: TabState[]) {
  return (draggedId: string, target: TabState, after: boolean) => {
    const from = tabs.findIndex((t) => t.id === draggedId);
    let to = tabs.findIndex((t) => t.id === target.id) + (after ? 1 : 0);
    if (from !== -1 && from < to) to -= 1;
    void call('tab:move', draggedId, to, target.workspaceId);
  };
}

function GroupHeader({ group, count }: { group: TabGroup; count: number }) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="flex items-center gap-1.5 px-2 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide no-drag" style={{ color: group.color }}>
      <button className="ae-icon-btn !w-5 !h-5" aria-label={group.collapsed ? 'Expand group' : 'Collapse group'} onClick={() => void call('group:update', group.id, { collapsed: !group.collapsed })}>
        {group.collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
      </button>
      {editing ? (
        <input
          autoFocus
          className="ae-input !h-6 !text-[11px]"
          defaultValue={group.name}
          onBlur={(e) => {
            setEditing(false);
            void call('group:update', group.id, { name: e.target.value });
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') setEditing(false);
          }}
        />
      ) : (
        <span className="flex-1 truncate-1" onDoubleClick={() => setEditing(true)}>
          {group.name || 'Group'} <span className="opacity-60">· {count}</span>
        </span>
      )}
      <button className="ae-icon-btn !w-5 !h-5 opacity-60" aria-label="Ungroup" title="Ungroup" onClick={() => void call('group:remove', group.id, false)}>
        <X size={12} />
      </button>
    </div>
  );
}

export function TabList({ shape }: { shape: 'horizontal' | 'vertical' | 'icon' }) {
  const snapshot = useSnapshot();
  const settings = useCore((s) => s.settings);
  const tabs = workspaceTabs(snapshot);
  const active = activeTabOf(snapshot);
  const activeSplit = splitOf(snapshot, active?.id);
  const onDropTab = useDropHandler(tabs);
  if (!snapshot) return null;
  const groups = snapshot.groups;
  const duration = motionDuration(settings, 0.18);

  const items: React.ReactNode[] = [];
  let lastGroup: string | null = null;
  for (const tab of tabs) {
    const group = groups.find((g) => g.id === tab.groupId) ?? null;
    if (shape === 'vertical' && group && group.id !== lastGroup) {
      items.push(<GroupHeader key={`g-${group.id}`} group={group} count={tabs.filter((t) => t.groupId === group.id).length} />);
    }
    lastGroup = group?.id ?? null;
    if (group?.collapsed && shape === 'vertical' && tab.id !== active?.id) continue;
    items.push(
      <motion.div
        key={tab.id}
        layout={duration > 0 ? 'position' : false}
        initial={duration > 0 ? { opacity: 0, scale: 0.96 } : false}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration }}
        className={shape === 'horizontal' ? (tab.pinned ? 'flex-none' : 'flex-1 min-w-[56px] max-w-[220px] flex') : 'w-full'}
      >
        <TabItem
          tab={tab}
          active={tab.id === active?.id || (activeSplit?.tabIds.includes(tab.id) ?? false)}
          inSplit={activeSplit?.tabIds.includes(tab.id) ?? false}
          shape={shape}
          group={group}
          onDropTab={onDropTab}
        />
      </motion.div>,
    );
  }

  const newTab = (
    <button className="ae-icon-btn no-drag flex-none" aria-label="New tab" title="New tab" onClick={() => void call('tab:create', {})}>
      <Plus />
    </button>
  );

  if (shape === 'horizontal') {
    return (
      <div role="tablist" className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto overflow-y-hidden px-1" style={{ scrollbarWidth: 'none' }}>
        <AnimatePresence initial={false}>{items}</AnimatePresence>
        {newTab}
      </div>
    );
  }
  return (
    <div role="tablist" aria-orientation="vertical" className={`flex flex-col gap-0.5 ${shape === 'icon' ? 'items-center' : ''}`}>
      {shape === 'vertical' ? (
        <button className="ae-btn no-drag justify-start w-full text-muted !px-2.5" onClick={() => void call('tab:create', {})}>
          <Plus /> New tab
        </button>
      ) : (
        newTab
      )}
      <AnimatePresence initial={false}>{items}</AnimatePresence>
    </div>
  );
}
