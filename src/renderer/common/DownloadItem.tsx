/**
 * One download, shared by the downloads panel and the downloads page: progress with speed and
 * time left, the actions the download supports, and warnings for files that can run programs,
 * files from plain http and files saved under a new name.
 */
import { useState } from 'react';
import { AlertTriangle, FileWarning, FolderOpen, Pause, Play, RotateCcw, Trash2, X } from 'lucide-react';
import type { DownloadInfo } from '@shared/types';
import { downloadStatusText } from '@shared/downloads';
import { hostOf } from '@shared/url';
import { call } from './api';

type Action = 'pause' | 'resume' | 'cancel' | 'open' | 'openAnyway' | 'show' | 'remove' | 'retry';

export function DownloadItem({ d, compact = false, icon }: { d: DownloadInfo; compact?: boolean; icon?: React.ReactNode }) {
  const [confirm, setConfirm] = useState(false);
  const act = (action: Action) => void call('downloads:action', d.id, action);
  const progress = d.totalBytes ? Math.min(1, d.receivedBytes / d.totalBytes) : 0;
  const btn = compact ? 'ae-icon-btn !w-7 !h-7' : 'ae-icon-btn';
  const size = compact ? 14 : undefined;
  const open = () => {
    if (d.status !== 'completed') return;
    if (d.danger) setConfirm(true);
    else act('open');
  };
  return (
    <div className={compact ? 'group rounded-[var(--ae-radius-sm)] px-3 py-2 hover:bg-[var(--ae-raised)]' : 'px-3 py-3 border-b border-ae-border last:border-0'} data-testid="download-item" data-id={d.id}>
      <div className="flex items-center gap-2">
        {d.danger ? <FileWarning size={15} className="text-[var(--ae-warning)] shrink-0" aria-label="Can run programs" /> : icon}
        <button className="flex-1 min-w-0 text-left disabled:cursor-default" disabled={d.status !== 'completed'} onClick={open} title={d.savePath}>
          <div className={`truncate-1 ${compact ? 'text-[13px]' : 'text-sm font-medium'}`}>{d.filename}</div>
          {!compact ? <div className="text-xs text-muted truncate-1">{d.url}</div> : null}
          <div className={`text-muted ${compact ? 'text-[11px]' : 'text-xs mt-0.5'}`} data-testid="download-status">
            {downloadStatusText(d)}
            {!compact && d.status === 'completed' ? ` · ${new Date(d.startedAt).toLocaleString()}` : ''}
          </div>
        </button>
        <div className="flex items-center gap-0.5">
          {d.status === 'progressing' ? (
            <button className={btn} aria-label="Pause" onClick={() => act('pause')}>
              <Pause size={size} />
            </button>
          ) : null}
          {d.status === 'paused' ? (
            <button className={btn} aria-label="Resume" title="Resume" onClick={() => act('resume')}>
              <Play size={size} />
            </button>
          ) : null}
          {d.status === 'interrupted' || d.status === 'cancelled' ? (
            <button className={btn} aria-label="Retry" onClick={() => act('retry')}>
              <RotateCcw size={size} />
            </button>
          ) : null}
          {d.status === 'completed' ? (
            <button className={btn} aria-label="Show in folder" onClick={() => act('show')}>
              <FolderOpen size={size} />
            </button>
          ) : null}
          {d.status === 'progressing' || d.status === 'paused' ? (
            <button className={btn} aria-label="Cancel" onClick={() => act('cancel')}>
              <X size={size} />
            </button>
          ) : (
            <button className={btn} aria-label="Remove from list" onClick={() => act('remove')}>
              <Trash2 size={size} />
            </button>
          )}
        </div>
      </div>
      {d.status === 'progressing' || d.status === 'paused' ? (
        <div className="mt-1.5 h-1 rounded-full bg-[var(--ae-raised)] overflow-hidden">
          <div className="h-full bg-[var(--ae-accent)] transition-[width]" style={{ width: `${(d.totalBytes ? progress : 0.3) * 100}%` }} />
        </div>
      ) : null}
      {d.danger || d.insecure || d.renamedFrom ? (
        <div className="mt-1.5 flex flex-col gap-0.5 text-[11px] text-muted" data-testid="download-notes">
          {d.danger ? (
            <span className="flex items-center gap-1 text-[var(--ae-warning)]">
              <AlertTriangle size={12} /> This file can run programs on your computer. Open it only if you trust {hostOf(d.url) || 'its source'}.
            </span>
          ) : null}
          {d.insecure ? <span>It came over an unencrypted (http) connection, so it may have been changed on the way.</span> : null}
          {d.renamedFrom ? <span>Saved as “{d.filename}” because “{d.renamedFrom}” was already in the folder.</span> : null}
        </div>
      ) : null}
      {confirm ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px]" role="alertdialog" aria-label="Open a file that can run programs">
          <span className="flex-1 min-w-[160px]">Open “{d.filename}”? It can make changes to your computer.</span>
          <button
            className="ae-btn !h-7 text-[12px]"
            onClick={() => {
              setConfirm(false);
              act('openAnyway');
            }}
          >
            Open anyway
          </button>
          <button className="ae-btn subtle !h-7 text-[12px]" onClick={() => setConfirm(false)}>
            Cancel
          </button>
        </div>
      ) : null}
    </div>
  );
}
