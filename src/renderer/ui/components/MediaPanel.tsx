/**
 * Media Center: every tab that played audio or video, with its own controls.
 *
 * The controls act on the page's own player (main frame only), the same way the page's own
 * buttons would. Sites keep their rules: a video whose page turns off picture-in-picture keeps
 * it off, and protected (DRM) streams are only paused, played or muted like any other player.
 */
import { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, Music, Pause, PictureInPicture2, Play, Video, Volume2, VolumeX, X } from 'lucide-react';
import type { MediaAction, MediaInfo } from '@shared/types';
import { formatTime } from '@shared/media';
import { call } from '@common/api';
import { Empty } from '@common/ui';
import { useSnapshot } from '../hooks';
import { useUi } from '../store';

function MediaRow({ m, muted, onChange }: { m: MediaInfo; muted: boolean; onChange: () => void }) {
  const notify = useUi((s) => s.notify);
  const act = (action: MediaAction, value?: number) =>
    void call('media:control', m.tabId, action, value)
      .then(onChange)
      .catch((err: unknown) => notify('error', err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'The page did not accept that.'));
  return (
    <div className="rounded-[var(--ae-radius-sm)] px-3 py-2.5 hover:bg-[var(--ae-raised)]" data-testid="media-row" data-tab={m.tabId}>
      <div className="flex items-center gap-2.5">
        {m.artwork ? (
          <img src={m.artwork} alt="" referrerPolicy="no-referrer" className="w-10 h-10 rounded object-cover shrink-0" />
        ) : (
          <div className="w-10 h-10 rounded bg-[var(--ae-raised)] grid place-items-center shrink-0 text-muted">{m.hasVideo ? <Video size={16} /> : <Music size={16} />}</div>
        )}
        <div className="flex-1 min-w-0">
          <div className="truncate-1 text-[13px]" data-testid="media-title">
            {m.title || 'Untitled'}
          </div>
          <div className="truncate-1 text-[11px] text-muted">{[m.artist, m.site].filter(Boolean).join(' · ')}</div>
        </div>
        <button className="ae-icon-btn !w-7 !h-7" aria-label="Go to tab" title="Go to tab" onClick={() => void call('tab:activate', m.tabId)}>
          <ArrowUpRight size={14} />
        </button>
      </div>
      <div className="flex items-center gap-1 mt-2">
        <button className="ae-icon-btn !w-8 !h-8" aria-label={m.playing ? 'Pause' : 'Play'} data-testid="media-play" onClick={() => act(m.playing ? 'pause' : 'play')}>
          {m.playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <span className="text-[11px] text-muted tabular-nums w-10 text-right">{formatTime(m.currentTime)}</span>
        <input
          type="range"
          className="flex-1 min-w-0"
          aria-label="Position"
          min={0}
          max={m.duration ?? 0}
          step={1}
          value={Math.min(m.currentTime, m.duration ?? 0)}
          disabled={m.duration === null}
          onChange={(e) => act('seek', Number(e.target.value))}
        />
        <span className="text-[11px] text-muted tabular-nums w-10">{formatTime(m.duration)}</span>
      </div>
      <div className="flex items-center gap-1 mt-1">
        <button className="ae-icon-btn !w-7 !h-7" aria-label={muted ? 'Unmute tab' : 'Mute tab'} data-testid="media-mute" onClick={() => void call('tab:mute', m.tabId, !muted).then(onChange)}>
          {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
        </button>
        <input
          type="range"
          className="w-24"
          aria-label="Volume"
          data-testid="media-volume"
          min={0}
          max={100}
          step={1}
          value={Math.round(m.volume * 100)}
          onChange={(e) => act('volume', Number(e.target.value) / 100)}
        />
        <span className="flex-1" />
        {m.hasVideo ? (
          <button
            className={`ae-icon-btn !w-7 !h-7 ${m.inPip ? 'active' : ''}`}
            aria-label={m.inPip ? 'Leave picture-in-picture' : 'Picture-in-picture'}
            title={m.canPip ? (m.inPip ? 'Leave picture-in-picture' : 'Picture-in-picture') : 'This site does not allow picture-in-picture'}
            data-testid="media-pip"
            disabled={!m.canPip && !m.inPip}
            onClick={() => act('pip')}
          >
            <PictureInPicture2 size={14} />
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function MediaPanel() {
  const snapshot = useSnapshot();
  const [list, setList] = useState<MediaInfo[] | null>(null);
  const refresh = useCallback(() => void call('media:list').then(setList).catch(() => setList([])), []);
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 1000);
    return () => clearInterval(timer);
  }, [refresh]);
  const mutedOf = (tabId: string) => Boolean(snapshot?.tabs.find((t) => t.id === tabId)?.muted);
  return (
    <div className="flex flex-col h-full" data-testid="media-panel">
      <div className="flex items-center gap-2 px-3 h-11 shrink-0">
        <span className="font-medium text-[13px] flex-1">Media</span>
        <button className="ae-icon-btn !w-7 !h-7" aria-label="Close media" onClick={() => useUi.getState().set({ sidePanel: null })}>
          <X size={15} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-1.5 pb-2">
        {list && list.length === 0 ? <Empty icon={<Music size={22} />} title="Nothing is playing">
            Tabs that play audio or video show up here.
          </Empty> : null}
        {list?.map((m) => (
          <MediaRow key={m.tabId} m={m} muted={mutedOf(m.tabId)} onChange={refresh} />
        ))}
        <p className="text-[11px] text-muted px-3 pt-3">Keyboard media keys and the system media controls go to the page through Chromium’s Media Session support. Tabs are not put to sleep while they play.</p>
      </div>
    </div>
  );
}
