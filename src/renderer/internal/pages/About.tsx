import { useEffect, useState } from 'react';
import { call, on } from '@common/api';
import { LiquidLogo } from '@common/LiquidLogo';
import { Section } from '@common/ui';
import { useCore } from '@common/store';
import { resolveTheme } from '@common/theme';

type Info = Awaited<ReturnType<typeof call<'app:info'>>>;
type Update = Awaited<ReturnType<typeof call<'update:status'>>>;

function updateText(u: Update): string {
  switch (u.state) {
    case 'idle':
      return 'Aether only looks for updates when you ask it to.';
    case 'unsupported':
      return u.message ?? 'Updates are not available in this build.';
    case 'checking':
      return 'Checking…';
    case 'none':
      return 'You have the latest version.';
    case 'available':
      return `Version ${u.version ?? ''} is available.`;
    case 'downloading':
      return `Downloading version ${u.version ?? ''}… ${u.percent ?? 0}%`;
    case 'ready':
      return `Version ${u.version ?? ''} is ready. Aether restarts to install it.`;
    case 'error':
      return `The update check failed: ${u.message ?? 'unknown error'}`;
  }
}

function Updates() {
  const [status, setStatus] = useState<Update>({ state: 'idle' });
  useEffect(() => {
    void call('update:status').then(setStatus);
    return on('update', setStatus);
  }, []);
  const busy = status.state === 'checking' || status.state === 'downloading';
  return (
    <Section title="Updates">
      <div className="flex items-center justify-between gap-4 py-2">
        <p className="text-sm text-muted" aria-live="polite">
          {updateText(status)}
        </p>
        {status.state === 'available' ? (
          <button className="ae-btn primary" onClick={() => void call('update:download')}>
            Download
          </button>
        ) : status.state === 'ready' ? (
          <button className="ae-btn primary" onClick={() => void call('update:install')}>
            Restart and install
          </button>
        ) : (
          <button className="ae-btn subtle" disabled={busy} onClick={() => void call('update:check').then(setStatus)}>
            Check for updates
          </button>
        )}
      </div>
    </Section>
  );
}

export default function About() {
  const [info, setInfo] = useState<Info | null>(null);
  const settings = useCore((s) => s.settings);
  const systemDark = useCore((s) => s.systemDark);
  useEffect(() => void call('app:info').then(setInfo), []);
  const accent = settings ? resolveTheme(settings, systemDark).colors.accent : '#7c9cff';
  return (
    <div className="max-w-3xl mx-auto px-8 py-12">
      <div className="flex items-center gap-5 mb-8">
        <LiquidLogo size={84} tint={accent} animate={settings?.performance.heavyEffects ?? true} />
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Aether</h1>
          <p className="text-muted">Version {info?.version ?? '…'}</p>
        </div>
      </div>
      <Section title="Under the hood">
        <div className="grid grid-cols-2 gap-y-2 text-sm py-2">
          <span className="text-muted">Electron</span>
          <span className="select-text">{info?.electron}</span>
          <span className="text-muted">Chromium</span>
          <span className="select-text">{info?.chrome}</span>
          <span className="text-muted">Node.js</span>
          <span className="select-text">{info?.node}</span>
          <span className="text-muted">Platform</span>
          <span className="select-text">
            {info?.platform} {info?.arch}
          </span>
          <span className="text-muted">Profile folder</span>
          <span className="select-text break-all">{info?.userData}</span>
        </div>
      </Section>
      <Updates />
      <Section title="Good to know">
        <ul className="text-sm text-muted list-disc pl-5 space-y-1.5 py-2">
          <li>Aether is built on Electron, which ships its own copy of Chromium. It updates when Aether updates.</li>
          <li>Extensions are limited to what Electron supports. Many Chrome Web Store extensions will not work.</li>
          <li>Web pages run in Chromium’s sandbox with context isolation; Aether does not turn these protections off.</li>
          <li>The AI assistant only talks to the providers you configure, and only sees a page when you choose to share it.</li>
        </ul>
      </Section>
    </div>
  );
}
