/**
 * AI Performance Monitor: figures Aether measured itself for recent requests (time to first
 * token, total time, tokens and speed as reported by the server) and the connection latency.
 * GPU and memory use of the AI server are not shown: Aether cannot measure them, and LM
 * Studio's API does not report them.
 */
import { useEffect, useState } from 'react';
import type { AiConnectionStatus, AiMetrics, AiRequestStats } from '@shared/ai';
import { call } from '../api';

const sec = (ms: number | undefined) => (ms === undefined ? '—' : `${(ms / 1000).toFixed(1)} s`);

function average(values: number[]): number | undefined {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : undefined;
}

function Figure({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-[var(--ae-radius-sm)] bg-[var(--ae-raised)] px-2.5 py-2 min-w-0" title={hint}>
      <div className="text-[10.5px] text-muted truncate">{label}</div>
      <div className="text-[15px] font-medium tabular-nums">{value}</div>
    </div>
  );
}

const outcomeText: Record<AiRequestStats['outcome'], string> = { done: 'Done', cancelled: 'Stopped', error: 'Error' };

export function AiMonitor({ status }: { status: AiConnectionStatus | null }) {
  const [metrics, setMetrics] = useState<AiMetrics | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => void call('ai:metrics').then((m) => alive && setMetrics(m));
    load();
    const t = setInterval(load, 1000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  const recent = metrics?.recent ?? [];
  const done = recent.filter((r) => r.outcome === 'done');
  const speed = average(done.map((r) => r.tokensPerSecond).filter((v): v is number => v !== undefined));
  const ttft = average(done.map((r) => r.ttftMs).filter((v): v is number => v !== undefined));
  const errors = recent.filter((r) => r.outcome === 'error').length;
  return (
    <section className="flex flex-col gap-2 p-3 text-[12px]" aria-label="AI performance">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
        <Figure label="Active requests" value={String(metrics?.active ?? 0)} />
        <Figure label="Waiting" value={String(metrics?.queued ?? 0)} />
        <Figure label="Server latency" value={status?.latencyMs !== undefined ? `${status.latencyMs} ms` : '—'} hint="Time the last connection check took." />
        <Figure label="Avg. first token" value={sec(ttft)} />
        <Figure label="Avg. speed" value={speed !== undefined ? `${speed.toFixed(1)} tok/s` : '—'} hint="Completion tokens per second, from token counts the server reported." />
        <Figure label="Errors (recent)" value={String(errors)} />
      </div>
      {recent.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-[11px] tabular-nums">
            <thead className="text-muted text-left">
              <tr>
                <th className="font-normal py-1 pr-2">Model</th>
                <th className="font-normal pr-2">First token</th>
                <th className="font-normal pr-2">Total</th>
                <th className="font-normal pr-2">Tokens in/out</th>
                <th className="font-normal pr-2">Speed</th>
                <th className="font-normal">Result</th>
              </tr>
            </thead>
            <tbody>
              {[...recent].reverse().slice(0, 12).map((r) => (
                <tr key={r.requestId} className="border-t border-ae-border">
                  <td className="py-1 pr-2 truncate max-w-[160px]" title={r.model}>
                    {r.model || '—'}
                  </td>
                  <td className="pr-2">{sec(r.ttftMs)}</td>
                  <td className="pr-2">{sec(r.totalMs)}</td>
                  <td className="pr-2">
                    {r.promptTokens ?? '—'} / {r.completionTokens ?? '—'}
                  </td>
                  <td className="pr-2">{r.tokensPerSecond !== undefined ? `${r.tokensPerSecond} tok/s` : '—'}</td>
                  <td className={r.outcome === 'error' ? 'text-[var(--ae-danger)]' : ''}>{r.outcome === 'error' && r.errorCode ? `Error (${r.errorCode})` : outcomeText[r.outcome]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="text-muted">No requests yet in this session.</div>
      )}
      <p className="text-[10.5px] text-muted">
        Measured by Aether for this session. Token counts come from the server; “—” means the server did not report them. GPU and memory use are not shown because Aether
        cannot measure them on the AI server.
      </p>
    </section>
  );
}
