/** The active AI connection, its live status and the actions on it, shared by the panel and the AI page. */
import { useEffect, useMemo, useState } from 'react';
import type { AiConnectionStatus } from '@shared/ai';
import type { AiProviderConfig } from '@shared/settings';
import { call, on } from '../api';
import { useCore } from '../store';

export interface Connection {
  provider: AiProviderConfig | null;
  providers: AiProviderConfig[];
  status: AiConnectionStatus | null;
  checking: boolean;
  recheck: () => Promise<void>;
  setModel: (model: string) => void;
  setActive: (id: string) => void;
}

export function useConnection(): Connection {
  const settings = useCore((s) => s.settings);
  const [status, setStatus] = useState<AiConnectionStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const provider = useMemo(
    () => settings?.ai.providers.find((p) => p.id === settings.ai.activeProviderId) ?? settings?.ai.providers[0] ?? null,
    [settings],
  );
  const providerId = provider?.id ?? null;
  const providerKey = provider ? `${provider.id}|${provider.baseUrl}` : null;

  // Keep the status fresh while a chat is open; reconnects by itself when the server returns.
  useEffect(() => {
    setStatus(null);
    if (!providerId) return;
    void call('ai:status', providerId).then((s) => s && setStatus(s));
    const off = on('ai:status', (s) => {
      if (s.providerId !== providerId) return;
      setStatus(s);
      setChecking(false);
    });
    setChecking(true);
    void call('ai:watch', providerId);
    return () => {
      off();
      void call('ai:watch', null);
    };
  }, [providerKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const setModel = (model: string) => {
    const s = useCore.getState().settings;
    if (!s || !provider) return;
    void useCore.getState().replaceSection('ai', { ...s.ai, providers: s.ai.providers.map((p) => (p.id === provider.id ? { ...p, model } : p)) });
  };

  // With no model chosen yet, take the one the server has loaded (or its first one).
  useEffect(() => {
    if (!provider || provider.model || status?.state !== 'online') return;
    const pick = status.models.find((m) => m.loaded) ?? status.models[0];
    if (pick) setModel(pick.id);
  }, [status, provider?.model]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    provider,
    providers: settings?.ai.providers ?? [],
    status,
    checking,
    recheck: async () => {
      if (!provider) return;
      setChecking(true);
      try {
        setStatus(await call('ai:check', provider.id));
      } finally {
        setChecking(false);
      }
    },
    setModel,
    setActive: (id) => {
      const s = useCore.getState().settings;
      if (s) void useCore.getState().replaceSection('ai', { ...s.ai, activeProviderId: id });
    },
  };
}

export const cleanError = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e));

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
