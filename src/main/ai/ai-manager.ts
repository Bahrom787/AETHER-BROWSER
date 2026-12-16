/**
 * AI Assistant backend. Requests go out from the main process only when the user sends a
 * message in the assistant panel. API keys are encrypted with the OS keychain through
 * Electron's safeStorage and never reach a renderer. Page text is only read when the user
 * explicitly asks for it (the UI asks for confirmation first by default).
 */
import { net, safeStorage } from 'electron';
import type { AiChatRequest } from '@shared/ipc';
import type { AppDatabase } from '../db/database';
import type { Broadcaster } from '../broadcaster';
import type { SettingsManager } from '../managers/settings-manager';
import { buildChatRequest, buildModelsRequest, parseModels, parseStreamData, SseParser, validateBaseUrl } from './providers';

const KEY_PREFIX = 'ai.key.';

export class AiManager {
  private controllers = new Map<string, AbortController>();

  constructor(
    private readonly db: AppDatabase,
    private readonly settings: SettingsManager,
    private readonly broadcaster: Broadcaster,
  ) {}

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

  private provider(providerId: string) {
    const provider = this.settings.get().ai.providers.find((p) => p.id === providerId);
    if (!provider) throw new Error('Provider not found. Add it in Settings → AI Assistant.');
    return { ...provider, baseUrl: validateBaseUrl(provider.baseUrl) };
  }

  async listModels(providerId: string): Promise<string[]> {
    const provider = this.provider(providerId);
    const request = buildModelsRequest(provider.kind, provider.baseUrl, this.getKey(providerId));
    const response = await net.fetch(request.url, { method: request.method, headers: request.headers });
    if (!response.ok) throw new Error(`The provider answered ${response.status} ${response.statusText}`);
    return parseModels(provider.kind, await response.json());
  }

  chat(request: AiChatRequest): void {
    const send = (event: Parameters<Broadcaster['toUi']>[1]) => this.broadcaster.toUi('ai:stream', event as never);
    void (async () => {
      const controller = new AbortController();
      this.controllers.set(request.requestId, controller);
      try {
        const provider = this.provider(request.providerId);
        const http = buildChatRequest(
          provider.kind,
          provider.baseUrl,
          this.getKey(provider.id),
          provider.model,
          request.messages.slice(-40).map((m) => ({ role: m.role, content: m.content.slice(0, 200_000) })),
        );
        const response = await net.fetch(http.url, {
          method: http.method,
          headers: http.headers,
          body: http.body,
          signal: controller.signal,
        });
        if (!response.ok || !response.body) {
          const text = await response.text().catch(() => '');
          throw new Error(`The provider answered ${response.status}: ${text.slice(0, 300)}`);
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        const parser = new SseParser();
        let finished = false;
        while (!finished) {
          const { value, done } = await reader.read();
          if (done) break;
          for (const data of parser.push(decoder.decode(value, { stream: true }))) {
            const parsed = parseStreamData(provider.kind, data);
            if (parsed.error) throw new Error(parsed.error);
            if (parsed.text) send({ requestId: request.requestId, type: 'delta', text: parsed.text });
            if (parsed.done) finished = true;
          }
        }
        send({ requestId: request.requestId, type: 'done' });
      } catch (error) {
        if (controller.signal.aborted) send({ requestId: request.requestId, type: 'done' });
        else send({ requestId: request.requestId, type: 'error', message: error instanceof Error ? error.message : String(error) });
      } finally {
        this.controllers.delete(request.requestId);
      }
    })();
  }

  cancel(requestId: string): void {
    this.controllers.get(requestId)?.abort();
  }
}
