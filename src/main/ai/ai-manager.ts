/**
 * AI Assistant backend. Requests go out from the main process only when the user sends a
 * message in the assistant or checks a connection. API keys and tokens are encrypted with the
 * OS keychain through Electron's safeStorage and never reach a renderer, a log or the settings
 * file. Page text is only read when the user explicitly asks for it (the UI asks first).
 */
import { net, safeStorage, type WebContents } from 'electron';
import type { AiConnectionStatus, AiDetectedServer, AiMetrics } from '@shared/ai';
import type { AiChatRequest, AiStreamEvent } from '@shared/ipc';
import type { AppDatabase } from '../db/database';
import type { Broadcaster } from '../broadcaster';
import type { SettingsManager } from '../managers/settings-manager';
import { AiClient } from './client';

const LAST_ONLINE_PREFIX = 'ai.lastOnline.';
const KEY_PREFIX = 'ai.key.';

export class AiManager {
  private readonly client: AiClient;
  /** Who asked for each running request: its answer streams back to that page only. */
  private readonly requesters = new Map<string, WebContents>();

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
      emit: (event) => this.deliver(event),
      emitStatus: (status) => this.broadcaster.toAll('ai:status', status),
      lastOnline: {
        get: (id) => {
          const at = this.db.getJson<number>(LAST_ONLINE_PREFIX + id);
          return typeof at === 'number' && Number.isFinite(at) ? at : undefined;
        },
        set: (id, at) => this.db.setJson(LAST_ONLINE_PREFIX + id, at),
      },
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

  chat(request: AiChatRequest, requester: WebContents): void {
    if (this.requesters.has(request.requestId)) throw new Error('A request with this id is already running');
    this.requesters.set(request.requestId, requester);
    // A page that closes or reloads mid-answer stops its request.
    const stop = () => this.client.cancel(request.requestId);
    const navigated = (details: { isMainFrame: boolean; isSameDocument: boolean }) => {
      if (details.isMainFrame && !details.isSameDocument) stop();
    };
    requester.once('destroyed', stop);
    requester.on('did-start-navigation', navigated);
    void this.client.chat(request).finally(() => {
      this.requesters.delete(request.requestId);
      if (!requester.isDestroyed()) {
        requester.off('destroyed', stop);
        requester.off('did-start-navigation', navigated);
      }
    });
  }

  private deliver(event: AiStreamEvent): void {
    const target = this.requesters.get(event.requestId);
    if (target && !target.isDestroyed()) target.send('aether-event:ai:stream', event);
  }

  /** Only the page that started a request may stop it. */
  cancel(requestId: string, requester?: WebContents): void {
    const owner = this.requesters.get(requestId);
    if (requester && owner && owner !== requester) return;
    this.client.cancel(requestId);
  }

  dispose(): void {
    this.client.dispose();
  }
}
