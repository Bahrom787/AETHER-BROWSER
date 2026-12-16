import { Download, FolderOpen, Pause, Play, RotateCcw, Trash2, X } from 'lucide-react';
import type { DownloadInfo } from '@shared/types';
import { call } from '@common/api';
import { Empty } from '@common/ui';
import { useUi } from '../store';

export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function downloadStatusText(d: DownloadInfo): string {
  switch (d.status) {
    case 'progressing':
      return `${formatBytes(d.receivedBytes)}${d.totalBytes ? ` of ${formatBytes(d.totalBytes)}` : ''}${d.speed ? ` · ${formatBytes(d.speed)}/s` : ''}`;
    case 'paused':
      return `Paused · ${formatBytes(d.receivedBytes)}${d.totalBytes ? ` of ${formatBytes(d.totalBytes)}` : ''}`;
    case 'completed':
      return formatBytes(d.totalBytes || d.receivedBytes);
    case 'cancelled':
      return 'Cancelled';
    case 'interrupted':
      return 'Failed';
  }
}

export function DownloadRow({ d }: { d: DownloadInfo }) {
  const act = (action: Parameters<typeof call<'downloads:action'>>[2]) => void call('downloads:action', d.id, action);
  const progress = d.totalBytes ? Math.min(1, d.receivedBytes / d.totalBytes) : 0;
  return (
    <div className="group rounded-[var(--ae-radius-sm)] px-3 py-2 hover:bg-[var(--ae-raised)]">
      <div className="flex items-center gap-2">
        <Download size={15} className="text-muted shrink-0" />
        <button className="flex-1 min-w-0 text-left" disabled={d.status !== 'completed'} onClick={() => act('open')} title={d.savePath}>
          <div className="truncate-1 text-[13px]">{d.filename}</div>
          <div className="text-[11px] text-muted">{downloadStatusText(d)}</div>
        </button>
        <div className="flex items-center gap-0.5">
          {d.status === 'progressing' ? (
            <button className="ae-icon-btn !w-7 !h-7" aria-label="Pause" onClick={() => act('pause')}>
              <Pause size={14} />
            </button>
          ) : null}
          {d.status === 'paused' ? (
            <button className="ae-icon-btn !w-7 !h-7" aria-label="Resume" onClick={() => act('resume')}>
              <Play size={14} />
            </button>
          ) : null}
          {d.status === 'interrupted' || d.status === 'cancelled' ? (
            <button className="ae-icon-btn !w-7 !h-7" aria-label="Retry" onClick={() => act('retry')}>
              <RotateCcw size={14} />
            </button>
          ) : null}
          {d.status === 'completed' ? (
            <button className="ae-icon-btn !w-7 !h-7" aria-label="Show in folder" onClick={() => act('show')}>
              <FolderOpen size={14} />
            </button>
          ) : null}
          {d.status === 'progressing' || d.status === 'paused' ? (
            <button className="ae-icon-btn !w-7 !h-7" aria-label="Cancel" onClick={() => act('cancel')}>
              <X size={14} />
            </button>
          ) : (
            <button className="ae-icon-btn !w-7 !h-7" aria-label="Remove from list" onClick={() => act('remove')}>
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>
      {d.status === 'progressing' || d.status === 'paused' ? (
        <div className="mt-1.5 h-1 rounded-full bg-[var(--ae-raised)] overflow-hidden">
          <div className="h-full bg-[var(--ae-accent)] transition-[width]" style={{ width: `${(d.totalBytes ? progress : 0.3) * 100}%` }} />
        </div>
      ) : null}
    </div>
  );
}

export function DownloadsPanel() {
  const downloads = useUi((s) => s.downloads);
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-2 px-3 h-11 shrink-0">
        <span className="font-medium text-[13px] flex-1">Downloads</span>
        <button className="ae-btn subtle !h-7 text-[12px]" onClick={() => void call('downloads:clear')}>
          Clear finished
        </button>
        <button className="ae-btn subtle !h-7 text-[12px]" onClick={() => void call('command:run', 'downloads.open')}>
          Open page
        </button>
        <button className="ae-icon-btn !w-7 !h-7" aria-label="Close downloads" onClick={() => useUi.getState().set({ sidePanel: null })}>
          <X size={15} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-1.5 pb-2">
        {downloads.length === 0 ? <Empty icon={<Download size={22} />} title="No downloads yet" /> : null}
        {[...downloads].sort((a, b) => b.startedAt - a.startedAt).map((d) => (
          <DownloadRow key={d.id} d={d} />
        ))}
      </div>
    </div>
  );
}
