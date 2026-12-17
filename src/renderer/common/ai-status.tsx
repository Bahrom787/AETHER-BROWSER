/** Connection status pieces shared by the assistant panel and Settings → AI assistant. */
import { isTailscaleHost, networkOfUrl } from '@shared/network';
import type { AiConnectionStatus } from '@shared/ai';
import type { AiProviderKind } from '@shared/settings';

const COLORS: Record<AiConnectionStatus['state'], string> = {
  unknown: 'var(--ae-muted)',
  checking: 'var(--ae-muted)',
  online: 'var(--ae-success)',
  'no-models': 'var(--ae-warning)',
  offline: 'var(--ae-danger)',
  unauthorized: 'var(--ae-warning)',
  error: 'var(--ae-danger)',
};

export function statusText(status: AiConnectionStatus | null, checking: boolean): string {
  if (checking && !status) return 'Checking the connection…';
  if (!status) return 'Not checked yet';
  const text = baseStatusText(status);
  return status.state !== 'online' && status.lastOnlineAt ? `${text} · last connected ${formatWhen(status.lastOnlineAt)}` : text;
}

/** "14:05" today, otherwise "17 Dec, 14:05". */
export function formatWhen(at: number, now = Date.now()): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return new Date(now).toDateString() === d.toDateString() ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
}

function baseStatusText(status: AiConnectionStatus): string {
  switch (status.state) {
    case 'online':
      return `Connected · ${status.models.length} model${status.models.length === 1 ? '' : 's'}${status.latencyMs !== undefined ? ` · ${status.latencyMs} ms` : ''}`;
    case 'no-models':
      return 'Connected, but no models are available';
    case 'offline':
      return 'Not reachable';
    case 'unauthorized':
      return 'Needs an API token';
    case 'checking':
      return 'Checking the connection…';
    default:
      return 'Connection problem';
  }
}

export function StatusDot({ status }: { status: AiConnectionStatus | null }) {
  return (
    <span
      aria-hidden
      className="inline-block w-2 h-2 rounded-full shrink-0"
      style={{ background: COLORS[status?.state ?? 'unknown'] }}
    />
  );
}

/** What to do when a local server is not answering. Shown only after a real failed check. */
export function StartServerSteps({ kind, baseUrl }: { kind: AiProviderKind; baseUrl: string }) {
  if (kind === 'lmstudio') {
    return (
      <ol className="list-decimal pl-4 flex flex-col gap-0.5">
        <li>Open LM Studio on the computer at {hostLabel(baseUrl)}.</li>
        <li>
          In the Developer tab, turn on <b>Start server</b> (or run <code>lms server start</code>).
        </li>
        <li>
          Load a model (or run <code>lms load</code>), or turn on just-in-time loading.
        </li>
        <li>Make sure the port matches the address above (LM Studio uses 1234 by default).</li>
      </ol>
    );
  }
  if (kind === 'ollama') {
    return (
      <ol className="list-decimal pl-4 flex flex-col gap-0.5">
        <li>Start Ollama (or run <code>ollama serve</code>).</li>
        <li>
          Download a model with <code>ollama pull</code> if you have none.
        </li>
      </ol>
    );
  }
  return <p>Start the server and check that the address and port are right.</p>;
}

function hostLabel(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl;
  }
}

/** Where the server is, and whether Aether's traffic to it is encrypted. */
export function networkLabel(baseUrl: string): { text: string; warn: boolean } {
  const network = networkOfUrl(baseUrl);
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return { text: 'Invalid address', warn: true };
  }
  const host = url.hostname;
  const http = url.protocol === 'http:';
  if (network === 'this-device') return { text: 'This computer', warn: false };
  if (network === 'internet') return { text: 'Internet', warn: false };
  if (isTailscaleHost(host)) return { text: http ? 'Private network (Tailscale, encrypted by Tailscale)' : 'Private network (Tailscale)', warn: false };
  return http ? { text: 'Private network, not encrypted (use https or a VPN such as Tailscale)', warn: true } : { text: 'Private network', warn: false };
}

export function NetworkNote({ baseUrl }: { baseUrl: string }) {
  const { text, warn } = networkLabel(baseUrl);
  return <span className={warn ? 'text-[var(--ae-warning)]' : undefined}>{text}</span>;
}
