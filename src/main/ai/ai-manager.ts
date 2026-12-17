/**
 * AI Assistant backend. Requests go out from the main process only when the user sends a
 * message in the assistant or checks a connection. API keys and tokens are encrypted with the
 * OS keychain through Electron's safeStorage and never reach a renderer, a log or the settings
 * file. Page text is only read when the user explicitly asks for it (the UI asks first).
 */
import { net, safeStorage } from 'electron';
import type { AiConnectionStatus, AiDetectedServer, AiMetrics } from '@shared/ai';
import type { AiChatRequest } from '@shared/ipc';
import type { AppDatabase } from '../db/database';
import type { Broadcaster } from '../broadcaster';
import type { SettingsManager } from '../managers/settings-manager';
import { AiClient } from './client';

const KEY_PREFIX = 'ai.key.';

export class AiManager {
  private readonly client: AiClient;

  constructor(
    private readonly db: AppDatabase,
    private readonly settings: SettingsManager,
    private readonly broadcaster: Broadcaster,
  ) {
    this.client = new AiClient({
      // Electron's net stack uses the system's certificate store and proxy settings.
      fetch: (url, init) => net.fetch(url, init),
      provider: (id) => this.settings.get().ai.providers.find((p) => p.id === id),
      getKey: (id) => this.getKey(id),
      emit: (event) => this.broadcaster.toUi('ai:stream', event),
      emitStatus: (status) => this.broadcaster.toAll('ai:status', status),
    });
  }

  encryptionAvailable(): boolean {
    return safeStorage.isEncryptionAvailable();
  }

  setKey(providerId: string, key: string): void {
    const trimmed = key.trim();
    if (!trimmed) throw new Error('Empty key');
    if (trimmed.length > 4096) throw new Error('Key is too long');
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('The system keychain is not available, so the key cannot be stored securely.');
    }
    this.db.setJson(KEY_PREFIX + providerId, safeStorage.encryptString(trimmed).toString('base64'));
  }

  hasKey(providerId: string): boolean {
    return this.db.getJson<string>(KEY_PREFIX + providerId) !== null;
  }

  removeKey(providerId: string): void {
    this.db.run('DELETE FROM kv WHERE key = ?', KEY_PREFIX + providerId);
  }

  private getKey(providerId: string): string | null {
    const stored = this.db.getJson<string>(KEY_PREFIX + providerId);
    if (!stored) return null;
    try {
      return safeStorage.decryptString(Buffer.from(stored, 'base64'));
    } catch {
      return null;
    }
  }

  async listModels(providerId: string): Promise<string[]> {
    const status = await this.client.check(providerId);
    if (status.state !== 'online' && status.state !== 'no-models') throw new Error(status.message ?? 'The server did not answer.');
    return status.models.map((m) => m.id);
  }

  check(providerId: string): Promise<AiConnectionStatus> {
    return this.client.check(providerId);
  }

  status(providerId: string): AiConnectionStatus | null {
    return this.client.lastStatus(providerId) ?? null;
  }

  watch(providerId: string | null): void {
    this.client.watch(providerId);
  }

  detectLocal(): Promise<AiDetectedServer[]> {
    return this.client.detectLocal();
  }

  metrics(): AiMetrics {
    return this.client.metrics();
  }

  chat(request: AiChatRequest): void {
    void this.client.chat(request);
  }

  cancel(requestId: string): void {
    this.client.cancel(requestId);
  }

  dispose(): void {
    this.client.dispose();
  }
}
