import { useEffect, type ReactNode } from 'react';
import type { InternalPage } from '@shared/url';
import { startCoreSync, useCore } from '@common/store';
import { applyAppearance, resolveTheme } from '@common/theme';
import { LiquidBackground } from '@common/LiquidBackground';
import { LiquidFilterDefs } from '@common/LiquidLogo';

const TITLES: Partial<Record<InternalPage, string>> = {
  newtab: 'New Tab',
  ai: 'AI Chat',
  settings: 'Settings',
  studio: 'Aether Studio',
  history: 'History',
  bookmarks: 'Bookmarks',
  downloads: 'Downloads',
  about: 'About Aether',
  performance: 'Performance',
  extensions: 'Extensions',
  reader: 'Reader',
};

/** Pages that talk to the browser: they follow the live theme and settings. */
export function BridgeShell({ page, children }: { page: InternalPage; children: ReactNode }) {
  const settings = useCore((s) => s.settings);
  const systemDark = useCore((s) => s.systemDark);
  const snapshot = useCore((s) => s.snapshot);
  useEffect(() => {
    document.title = TITLES[page] ?? 'Aether';
    startCoreSync();
  }, [page]);
  const workspaceTheme = snapshot?.workspaces.find((w) => w.id === snapshot.activeWorkspaceId)?.themeId ?? null;
  useEffect(() => {
    if (settings) applyAppearance(settings, systemDark, workspaceTheme);
  }, [settings, systemDark, workspaceTheme]);
  if (!settings) return <div className="h-full" style={{ background: 'var(--ae-base)' }} />;
  const { colors } = resolveTheme(settings, systemDark, workspaceTheme);
  const bg = settings.appearance.background;
  // Only the new tab page shows the wallpaper; other pages use a calm, still gradient.
  const showWallpaper = page === 'newtab' && settings.dashboard.showWallpaper;
  return (
    <>
      <LiquidFilterDefs />
      <LiquidBackground
        type={showWallpaper ? bg.type : 'gradient'}
        value={bg.value}
        dim={showWallpaper ? bg.dim : 0.35}
        colors={{ base: colors.base, g1: colors.gradient[0], g2: colors.gradient[1], g3: colors.gradient[2] }}
        paused={!settings.performance.heavyEffects}
        mediaUrl={(id) => `aether://media/${encodeURIComponent(id)}`}
      />
      <div className="relative min-h-full">{children}</div>
    </>
  );
}

/** Pages without the bridge use the system colour scheme and the default palette. */
export function PlainShell({ children }: { children: ReactNode }) {
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => (document.documentElement.dataset['scheme'] = media.matches ? 'dark' : 'light');
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, []);
  return <div className="min-h-full" style={{ background: 'radial-gradient(1000px 700px at 20% 10%, var(--ae-g1), transparent 60%), var(--ae-base)' }}>{children}</div>;
}

export function PageHeader({ title, icon, actions, subtitle }: { title: string; icon?: ReactNode; actions?: ReactNode; subtitle?: string }) {
  return (
    <header className="flex items-center gap-3 mb-6">
      {icon ? <span className="text-[var(--ae-accent)]">{icon}</span> : null}
      <div className="flex-1 min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle ? <p className="text-sm text-muted mt-0.5">{subtitle}</p> : null}
      </div>
      {actions}
    </header>
  );
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e);
}
