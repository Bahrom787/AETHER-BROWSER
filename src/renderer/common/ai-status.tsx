/** Connection status pieces shared by the assistant panel and Settings → AI assistant. */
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
