/**
 * The part of the AI assistant that talks to servers: connection checks, streaming chat,
 * timeouts, cancelling, one request at a time per provider, and measured figures. It has no
 * Electron imports, so unit tests run it against a real local HTTP server.
 *
 * Nothing here invents data: a status is only "online" after the server answered, and token
 * counts and speeds are only reported when the server sent them.
 */
import type { AiConnectionStatus, AiDetectedServer, AiMetrics, AiModelInfo, AiRequestStats } from '@shared/ai';
import { LOCAL_SERVER_CANDIDATES } from '@shared/ai';
import type { AiChatRequest, AiStreamEvent } from '@shared/ipc';
import type { AiProviderConfig } from '@shared/settings';
import { AiError, classifyHttpError, classifyMessage, classifyNetworkError, timeoutError, type ErrorContext, type TimeoutPhase } from './errors';
import {
  buildChatRequest,
  buildLmStudioModelsRequest,
  buildModelsRequest,
  fitToContext,
  isOpenAiStyle,
  mergeModelInfo,
  parseLmStudioModels,
  parseModels,
  parseStreamData,
  SseParser,
  validateBaseUrl,
  withSystemPrompt,
  type HttpRequest,
} from './providers';

export type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<Response>;

export interface AiClientDeps {
  fetch: FetchFn;
  provider: (providerId: string) => AiProviderConfig | undefined;
  getKey: (providerId: string) => string | null;
  emit: (event: AiStreamEvent) => void;
  emitStatus: (status: AiConnectionStatus) => void;
  /** Remembered time of the last successful check, kept across restarts. */
  lastOnline?: { get: (providerId: string) => number | undefined; set: (providerId: string, at: number) => void };
  now?: () => number;
}

/** Re-check delays while a watched server is unreachable, then once a minute while it is up. */
export const RECHECK_DELAYS_MS = [3_000, 5_000, 10_000, 20_000, 30_000, 60_000];
export const ONLINE_RECHECK_MS = 60_000;
const RECENT_LIMIT = 50;
const MAX_MESSAGES = 200;

interface Queued {
  controller: AbortController;
}

export class AiClient {
  private readonly now: () => number;
  private readonly statuses = new Map<string, AiConnectionStatus>();
  private readonly controllers = new Map<string, AbortController>();
  /** The tail of each provider's request chain: requests run one after another. */
  private readonly chains = new Map<string, Promise<void>>();
  private readonly waiting = new Map<string, Queued>();
  private active = 0;
  private readonly recent: AiRequestStats[] = [];
  private watched: string | null = null;
  private watchTimer: ReturnType<typeof setTimeout> | null = null;
  private watchFailures = 0;

  constructor(private readonly deps: AiClientDeps) {
    this.now = deps.now ?? Date.now;
  }

  private config(providerId: string): AiProviderConfig {
    const provider = this.deps.provider(providerId);
    if (!provider) throw new AiError('bad-address', 'Provider not found. Add it in Settings → AI assistant.');
    try {
      return { ...provider, baseUrl: validateBaseUrl(provider.baseUrl) };
    } catch (error) {
      throw new AiError('bad-address', error instanceof Error ? error.message : 'The server address is not valid.');
    }
  }

  private ctx(provider: AiProviderConfig, model?: string): ErrorContext {
    return { kind: provider.kind, name: provider.name, baseUrl: provider.baseUrl, ...(model ? { model } : {}) };
  }

  /**
   * Fetch with a deadline for the response headers. The outer signal (cancel, idle limit) keeps
   * working on the response body after the headers arrive.
   */
  private async request(http: HttpRequest, timeoutMs: number, ctx: ErrorContext, outer?: AbortSignal, phase: TimeoutPhase = 'connect'): Promise<Response> {
    const deadline = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      deadline.abort();
    }, timeoutMs);
    const signal = outer ? AbortSignal.any([outer, deadline.signal]) : deadline.signal;
    try {
      return await this.deps.fetch(http.url, { method: http.method, headers: http.headers, ...(http.body ? { body: http.body } : {}), signal });
    } catch (error) {
      if (timedOut) throw timeoutError(phase, Math.round(timeoutMs / 1000), ctx);
      if (outer?.aborted) throw error;
      throw classifyNetworkError(error, ctx);
    } finally {
      clearTimeout(timer);
    }
  }

  lastStatus(providerId: string): AiConnectionStatus | undefined {
    return this.statuses.get(providerId);
  }

  /** Asks the server which models it has. Never reports "online" without an answer. */
  async check(providerId: string): Promise<AiConnectionStatus> {
    const started = this.now();
    let provider: AiProviderConfig;
    try {
      provider = this.config(providerId);
    } catch (error) {
      const e = error instanceof AiError ? error : classifyNetworkError(error, { kind: 'openai-compatible', name: 'AI', baseUrl: '' });
      return this.setStatus({ providerId, state: 'error', baseUrl: this.deps.provider(providerId)?.baseUrl ?? '', checkedAt: started, models: [], code: e.code, message: e.message });
    }
    const ctx = this.ctx(provider);
    const key = this.deps.getKey(providerId);
    const timeoutMs = provider.timeouts.connectSec * 1000;
    try {
      const details = provider.kind === 'lmstudio' ? this.lmStudioDetails(provider, key, timeoutMs, ctx) : Promise.resolve(null);
      const response = await this.request(buildModelsRequest(provider.kind, provider.baseUrl, key), timeoutMs, ctx);
      const latencyMs = this.now() - started;
      if (!response.ok) throw classifyHttpError(response.status, await response.text().catch(() => ''), ctx);
      const ids = parseModels(provider.kind, await response.json());
      const extra = await details;
      const models = extra ? mergeModelInfo(ids, extra) : mergeModelInfo(ids, []);
      return this.setStatus({
        providerId,
        state: models.length ? 'online' : 'no-models',
        baseUrl: provider.baseUrl,
        checkedAt: this.now(),
        latencyMs,
        models,
        ...(extra ? { lmStudioDetails: true } : {}),
        ...(models.length
          ? {}
          : {
              code: 'no-model-loaded' as const,
              message:
                provider.kind === 'lmstudio'
                  ? 'LM Studio is running but lists no models. Load a model in LM Studio (or run "lms load"), or turn on just-in-time model loading.'
                  : `${provider.name} is running but lists no models.`,
            }),
      });
    } catch (error) {
      const e = error instanceof AiError ? error : classifyNetworkError(error, ctx);
      const state = e.code === 'unauthorized' ? 'unauthorized' : e.code === 'unreachable' || e.code === 'timeout' || e.code === 'not-found-host' ? 'offline' : 'error';
      return this.setStatus({ providerId, state, baseUrl: provider.baseUrl, checkedAt: this.now(), models: [], code: e.code, message: e.message });
    }
  }

  /** LM Studio's REST API is optional extra detail; older versions do not have it. */
  private async lmStudioDetails(provider: AiProviderConfig, key: string | null, timeoutMs: number, ctx: ErrorContext): Promise<AiModelInfo[] | null> {
    try {
      const response = await this.request(buildLmStudioModelsRequest(provider.baseUrl, key), timeoutMs, ctx);
      if (!response.ok) return null;
      const models = parseLmStudioModels(await response.json());
      return models.length ? models : null;
    } catch {
      return null;
    }
  }

  private setStatus(status: AiConnectionStatus): AiConnectionStatus {
    if (status.state === 'online' || status.state === 'no-models') {
      status.lastOnlineAt = status.checkedAt;
      this.deps.lastOnline?.set(status.providerId, status.checkedAt);
    } else {
      const last = this.statuses.get(status.providerId)?.lastOnlineAt ?? this.deps.lastOnline?.get(status.providerId);
      if (last) status.lastOnlineAt = last;
    }
    this.statuses.set(status.providerId, status);
    this.deps.emitStatus(status);
    if (status.providerId === this.watched) this.scheduleWatch(status);
    return status;
  }

  /**
   * Keeps one provider's status fresh while the assistant is open: re-checks quickly after a
   * failure (so it reconnects when the server comes back) and once a minute while it is up.
   * Any check, including one the user started, resets the schedule.
   */
  watch(providerId: string | null): void {
    if (this.watchTimer) clearTimeout(this.watchTimer);
    this.watchTimer = null;
    this.watched = providerId;
    this.watchFailures = 0;
    if (providerId) void this.check(providerId);
  }

  private scheduleWatch(status: AiConnectionStatus): void {
    if (this.watchTimer) clearTimeout(this.watchTimer);
    const up = status.state === 'online';
    this.watchFailures = up ? 0 : this.watchFailures + 1;
    const delay = up ? ONLINE_RECHECK_MS : RECHECK_DELAYS_MS[Math.min(this.watchFailures, RECHECK_DELAYS_MS.length) - 1]!;
    const providerId = status.providerId;
    this.watchTimer = setTimeout(() => {
      if (this.watched === providerId) void this.check(providerId);
    }, delay);
    this.watchTimer.unref?.();
  }

  /** Looks for servers on this computer only (loopback addresses). */
  async detectLocal(timeoutMs = 1500): Promise<AiDetectedServer[]> {
    const found = await Promise.all(
      LOCAL_SERVER_CANDIDATES.map(async (candidate) => {
        const ctx: ErrorContext = { kind: candidate.kind, name: candidate.name, baseUrl: candidate.baseUrl };
        try {
          const response = await this.request(buildModelsRequest(candidate.kind, candidate.baseUrl, null), timeoutMs, ctx);
          // 401 still means a server is there: LM Studio with authentication turned on.
          if (response.status === 401 || response.status === 403) return { ...candidate, models: [] };
          if (!response.ok) return null;
          const models = mergeModelInfo(parseModels(candidate.kind, await response.json()), []).map((m) => m.id);
          return { ...candidate, models };
        } catch {
          return null;
        }
      }),
    );
    return found.filter((s): s is AiDetectedServer => s !== null);
  }

  metrics(): AiMetrics {
    return { active: this.active, queued: this.waiting.size, recent: [...this.recent] };
  }

  cancel(requestId: string): void {
    this.controllers.get(requestId)?.abort();
    this.waiting.get(requestId)?.controller.abort();
  }

  /** Starts a request. Requests to the same provider wait for the one before them. */
  chat(request: AiChatRequest): Promise<void> {
    const controller = new AbortController();
    this.controllers.set(request.requestId, controller);
    const previous = this.chains.get(request.providerId);
    if (previous) {
      this.waiting.set(request.requestId, { controller });
      this.deps.emit({ requestId: request.requestId, type: 'queued', position: [...this.waiting.keys()].length });
    }
    const run = (previous ?? Promise.resolve()).then(async () => {
      this.waiting.delete(request.requestId);
      await this.run(request, controller);
    });
    const tail = run.catch(() => undefined);
    this.chains.set(request.providerId, tail);
    void tail.then(() => {
      if (this.chains.get(request.providerId) === tail) this.chains.delete(request.providerId);
    });
    return tail;
  }

  private record(stats: AiRequestStats): AiRequestStats {
    this.recent.push(stats);
    if (this.recent.length > RECENT_LIMIT) this.recent.shift();
    return stats;
  }

  private async run(request: AiChatRequest, controller: AbortController): Promise<void> {
    const { requestId, providerId } = request;
    const startedAt = this.now();
    let firstTokenAt: number | undefined;
    let model = '';
    let promptTokens: number | undefined;
    let completionTokens: number | undefined;
    let finishReason: string | undefined;
    const stats = (outcome: AiRequestStats['outcome'], errorCode?: AiError['code']): AiRequestStats => {
      const totalMs = this.now() - startedAt;
      const generationMs = firstTokenAt !== undefined ? this.now() - firstTokenAt : 0;
      return this.record({
        requestId,
        providerId,
        model,
        startedAt,
        totalMs,
        outcome,
        ...(firstTokenAt !== undefined ? { ttftMs: firstTokenAt - startedAt } : {}),
        ...(promptTokens !== undefined ? { promptTokens } : {}),
        ...(completionTokens !== undefined ? { completionTokens } : {}),
        ...(completionTokens && generationMs > 0 ? { tokensPerSecond: Math.round((completionTokens / (generationMs / 1000)) * 10) / 10 } : {}),
        ...(finishReason ? { finishReason } : {}),
        ...(errorCode ? { errorCode } : {}),
      });
    };

    if (controller.signal.aborted) {
      this.controllers.delete(requestId);
      this.deps.emit({ requestId, type: 'done', cancelled: true, stats: stats('cancelled') });
      return;
    }
    this.active++;
    let ctx: ErrorContext = { kind: 'openai-compatible', name: 'AI', baseUrl: '' };
    // Which wait ended the request, if a timer did.
    let timedOut: { phase: TimeoutPhase; seconds: number } | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const arm = (phase: TimeoutPhase, seconds: number) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timedOut = { phase, seconds };
        controller.abort();
      }, seconds * 1000);
    };
    try {
      const provider = this.config(providerId);
      model = provider.model;
      ctx = this.ctx(provider, model);
      if (!model) throw new AiError('no-model', `Choose a model for ${provider.name} first.`);
      const messages = withSystemPrompt(
        request.messages.slice(-MAX_MESSAGES).map((m) => ({ role: m.role, content: m.content.slice(0, 400_000) })),
        provider.params.systemPrompt,
      );
      // Keep within the context the user set, or the one LM Studio says the model was loaded with.
      const loadedContext = this.statuses.get(providerId)?.models.find((m) => m.id === model)?.loadedContext;
      const contextLength = provider.params.contextLength ?? loadedContext ?? null;
      const fitted = fitToContext(messages, contextLength, provider.params.maxTokens ?? Math.min(2048, Math.floor((contextLength ?? 4096) / 4)));
      this.deps.emit({ requestId, type: 'started', model, ...(fitted.dropped ? { trimmed: fitted.dropped } : {}) });

      const key = this.deps.getKey(provider.id);
      // A mode may set its own temperature for this request.
      const params = typeof request.temperature === 'number' ? { ...provider.params, temperature: request.temperature } : provider.params;
      const send = async (includeUsage: boolean) =>
        this.request(
          buildChatRequest(provider.kind, provider.baseUrl, key, model, fitted.messages, { params, includeUsage }),
          provider.timeouts.firstTokenSec * 1000,
          ctx,
          controller.signal,
          'first-token',
        );
      const usageOption = isOpenAiStyle(provider.kind);
      let response = await send(usageOption);
      if (!response.ok && usageOption && (response.status === 400 || response.status === 422)) {
        // A strict server that rejects stream_options: try once without it.
        const body = await response.text().catch(() => '');
        if (/stream_options|include_usage/i.test(body)) response = await send(false);
        else throw classifyHttpError(response.status, body, ctx);
      }
      if (!response.ok || !response.body) throw classifyHttpError(response.status, await response.text().catch(() => ''), ctx);

      // The first-token limit counts from when the request was sent.
      arm('first-token', Math.max(1, provider.timeouts.firstTokenSec - Math.floor((this.now() - startedAt) / 1000)));
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const parser = new SseParser();
      let finished = false;
      let raw = '';
      while (!finished) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        if (raw.length < 2000) raw += chunk;
        for (const data of parser.push(chunk)) {
          const part = parseStreamData(provider.kind, data);
          if (part.error) throw classifyMessage(part.error, ctx) ?? new AiError('server', `${provider.name}: ${part.error.slice(0, 300)}`);
          if (part.text || part.reasoning) {
            if (firstTokenAt === undefined) firstTokenAt = this.now();
            arm('idle', provider.timeouts.idleSec);
            if (part.reasoning) this.deps.emit({ requestId, type: 'reasoning', text: part.reasoning });
            if (part.text) this.deps.emit({ requestId, type: 'delta', text: part.text });
          }
          if (part.usage?.promptTokens !== undefined) promptTokens = part.usage.promptTokens;
          if (part.usage?.completionTokens !== undefined) completionTokens = part.usage.completionTokens;
          if (part.finishReason) finishReason = part.finishReason;
          if (part.done) finished = true;
        }
      }
      if (firstTokenAt === undefined && !raw.includes('data:')) {
        // Not a stream at all: some servers answer an error as a plain JSON body with status 200.
        const fromBody = classifyMessage(raw, ctx);
        if (fromBody) throw fromBody;
      }
      this.deps.emit({ requestId, type: 'done', stats: stats('done') });
    } catch (error) {
      if (timedOut) {
        const t = timedOut as { phase: TimeoutPhase; seconds: number };
        const e = timeoutError(t.phase, t.seconds, ctx);
        this.deps.emit({ requestId, type: 'error', message: e.message, code: e.code, stats: stats('error', e.code) });
      } else if (controller.signal.aborted) {
        this.deps.emit({ requestId, type: 'done', cancelled: true, stats: stats('cancelled') });
      } else {
        const e = error instanceof AiError ? error : classifyNetworkError(error, ctx);
        this.deps.emit({ requestId, type: 'error', message: e.message, code: e.code, stats: stats('error', e.code) });
      }
    } finally {
      if (timer) clearTimeout(timer);
      this.active--;
      this.controllers.delete(requestId);
    }
  }

  dispose(): void {
    this.watch(null);
    for (const controller of this.controllers.values()) controller.abort();
  }
}
