import { Download, FolderOpen, Pause, Play, RotateCcw, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DownloadInfo } from '@shared/types';
import { call, on } from '@common/api';
import { Empty } from '@common/ui';
import { PageHeader } from '../Shell';

export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export default function Downloads() {
  const [items, setItems] = useState<DownloadInfo[]>([]);
  const [query, setQuery] = useState('');
  useEffect(() => {
    void call('downloads:list').then(setItems);
    return on('downloads', setItems);
  }, []);
  const act = (id: string, action: 'pause' | 'resume' | 'cancel' | 'open' | 'show' | 'remove' | 'retry') => void call('downloads:action', id, action);
  const shown = items.filter((d) => !query || d.filename.toLowerCase().includes(query.toLowerCase()) || d.url.includes(query)).sort((a, b) => b.startedAt - a.startedAt);
  return (
    <div className="max-w-4xl mx-auto px-8 py-10">
      <PageHeader
        title="Downloads"
        icon={<Download size={26} />}
        actions={
          <div className="flex gap-2">
            <input className="ae-input !w-64" placeholder="Search downloads" value={query} onChange={(e) => setQuery(e.target.value)} />
            <button className="ae-btn subtle" onClick={() => void call('downloads:clear')}>
              Clear finished
            </button>
          </div>
        }
      />
      <div className="glass rim ae-card p-2">
        {shown.length === 0 ? <Empty icon={<Download size={24} />} title="No downloads" /> : null}
        {shown.map((d) => {
          const progress = d.totalBytes ? d.receivedBytes / d.totalBytes : 0;
          return (
            <div key={d.id} className="flex items-center gap-3 px-3 py-3 border-b border-ae-border last:border-0">
              <div className="flex-1 min-w-0">
                <button className="text-sm font-medium truncate-1 text-left max-w-full disabled:cursor-default" disabled={d.status !== 'completed'} onClick={() => act(d.id, 'open')}>
                  {d.filename}
                </button>
                <div className="text-xs text-muted truncate-1">{d.url}</div>
                <div className="text-xs text-muted mt-0.5">
                  {d.status === 'progressing'
                    ? `${formatBytes(d.receivedBytes)} of ${d.totalBytes ? formatBytes(d.totalBytes) : '?'}${d.speed ? ` · ${formatBytes(d.speed)}/s` : ''}`
                    : d.status === 'completed'
                      ? `${formatBytes(d.totalBytes || d.receivedBytes)} · ${new Date(d.startedAt).toLocaleString()}`
                      : d.status === 'paused'
                        ? 'Paused'
                        : d.status === 'cancelled'
                          ? 'Cancelled'
                          : 'Failed'}
                </div>
                {d.status === 'progressing' || d.status === 'paused' ? (
                  <div className="mt-1.5 h-1 rounded-full bg-ae-raised overflow-hidden">
                    <div className="h-full bg-ae-accent" style={{ width: `${progress * 100}%` }} />
                  </div>
                ) : null}
              </div>
              <div className="flex gap-1">
                {d.status === 'progressing' ? (
                  <button className="ae-icon-btn" aria-label="Pause" onClick={() => act(d.id, 'pause')}>
                    <Pause />
                  </button>
                ) : null}
                {d.status === 'paused' ? (
                  <button className="ae-icon-btn" aria-label="Resume" onClick={() => act(d.id, 'resume')}>
                    <Play />
                  </button>
                ) : null}
                {d.status === 'interrupted' || d.status === 'cancelled' ? (
                  <button className="ae-icon-btn" aria-label="Retry" onClick={() => act(d.id, 'retry')}>
                    <RotateCcw />
                  </button>
                ) : null}
                {d.status === 'completed' ? (
                  <button className="ae-icon-btn" aria-label="Show in folder" onClick={() => act(d.id, 'show')}>
                    <FolderOpen />
                  </button>
                ) : null}
                {d.status === 'progressing' || d.status === 'paused' ? (
                  <button className="ae-icon-btn" aria-label="Cancel" onClick={() => act(d.id, 'cancel')}>
                    <X />
                  </button>
                ) : (
                  <button className="ae-icon-btn" aria-label="Remove from list" onClick={() => act(d.id, 'remove')}>
                    <Trash2 />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
