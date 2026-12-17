/**
 * Turns network failures and server answers into one clear message per cause, with the next
 * step the user can take. Pure functions, so every case is unit-tested.
 */
import type { AiErrorCode } from '@shared/ai';
import type { AiProviderKind } from '@shared/settings';

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AiError';
  }
}

export interface ErrorContext {
  kind: AiProviderKind;
  name: string;
  baseUrl: string;
  model?: string;
}

const SNIPPET = 300;

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Pulls a readable message out of an error body: OpenAI-style JSON, plain text or HTML. */
export function errorBodyText(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) return '';
  try {
    const json = JSON.parse(trimmed) as { error?: unknown; message?: unknown; detail?: unknown };
    const err = json.error;
    if (typeof err === 'string') return err.slice(0, SNIPPET);
    if (err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string') {
      return ((err as { message: string }).message).slice(0, SNIPPET);
    }
    if (typeof json.message === 'string') return json.message.slice(0, SNIPPET);
    if (typeof json.detail === 'string') return json.detail.slice(0, SNIPPET);
  } catch {
    // Not JSON.
  }
  return trimmed.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, SNIPPET);
}

/** Recognises causes from the server's own words. Checked before the HTTP status. */
export function classifyMessage(text: string, ctx: ErrorContext): AiError | null {
  const lmStudio = ctx.kind === 'lmstudio';
  if (/out of memory|insufficient (?:memory|vram)|not enough (?:memory|vram)|failed to allocate|\boom\b|cudaMalloc|unable to allocate/i.test(text)) {
    return new AiError(
      'out-of-memory',
      lmStudio
        ? 'The model ran out of memory. In LM Studio, load it again with a shorter context length, fewer layers offloaded to the GPU or a smaller quantization, then try again.'
        : 'The server ran out of memory for this model. Use a smaller model or a shorter context, then try again.',
    );
  }
  if (/context (?:length|window|size)|n_ctx|maximum context|too many tokens|exceeds? the (?:context|maximum)|prompt is too long|context overflow/i.test(text)) {
    return new AiError(
      'context-overflow',
      lmStudio
        ? 'The conversation is longer than the context the model was loaded with. Start a new chat, send less page text, or load the model with a longer context in LM Studio.'
        : "The conversation is longer than the model's context window. Start a new chat or send less page text.",
    );
  }
  if (/no models? (?:is |are )?loaded|no model loaded|load a model/i.test(text)) {
    return new AiError(
      'no-model-loaded',
      'No model is loaded in LM Studio. Load one in LM Studio (or run "lms load"), or turn on just-in-time model loading in its server settings.',
    );
  }
  if (/model[^.]{0,80}(?:not found|does not exist|not available|unknown)|no model (?:with|named|found)|invalid model/i.test(text)) {
    return new AiError(
      'model-not-found',
      `The model "${ctx.model ?? ''}" is not available on ${ctx.name}. ${lmStudio ? 'Download or load it in LM Studio, or ' : ''}Pick another model from the list.`,
    );
  }
  return null;
}

export function classifyHttpError(status: number, body: string, ctx: ErrorContext): AiError {
  const text = errorBodyText(body);
  const fromText = classifyMessage(text, ctx);
  if (fromText) return fromText;
  if (status === 401 || status === 403) {
    return new AiError(
      'unauthorized',
      ctx.kind === 'lmstudio'
        ? `LM Studio refused the request (${status}) because it requires an API token. Create one in LM Studio's server settings and paste it in Settings → AI assistant.`
        : `${ctx.name} refused the request (${status}). Check the API key in Settings → AI assistant.`,
    );
  }
  if (status === 404) {
    return ctx.model
      ? new AiError('model-not-found', `${ctx.name} has no model "${ctx.model}" or no chat API at ${ctx.baseUrl}. Check the model and the address (it usually ends in /v1).`)
      : new AiError('bad-address', `${ctx.name} has no API at ${ctx.baseUrl}. Check the address (for LM Studio it is usually http://127.0.0.1:1234/v1).`);
  }
  if (status === 429) return new AiError('rate-limited', `${ctx.name} is limiting requests (429). Wait a moment and try again.${text ? ` ${text}` : ''}`);
  if (status >= 500) return new AiError('server', `${ctx.name} had an error (${status})${text ? `: ${text}` : '.'}`);
  return new AiError('unknown', `${ctx.name} answered ${status}${text ? `: ${text}` : '.'}`);
}

export type TimeoutPhase = 'connect' | 'first-token' | 'idle';

export function timeoutError(phase: TimeoutPhase, seconds: number, ctx: ErrorContext): AiError {
  if (phase === 'connect') {
    return new AiError('timeout', `${ctx.name} did not answer within ${seconds} s at ${hostOf(ctx.baseUrl)}. Check that the server is running and reachable.`);
  }
  if (phase === 'first-token') {
    return new AiError(
      'timeout',
      `The model did not start answering within ${seconds} s. A large model may still be loading${ctx.kind === 'lmstudio' ? ' in LM Studio' : ''}: wait and try again, or raise the limit in Settings → AI assistant.`,
    );
  }
  return new AiError('timeout', `The answer stopped for ${seconds} s, so Aether ended the request.`);
}

/** Errors thrown by Electron's net.fetch carry Chromium's net::ERR_* names. */
export function classifyNetworkError(error: unknown, ctx: ErrorContext): AiError {
  if (error instanceof AiError) return error;
  const message = error instanceof Error ? `${error.message} ${String((error as { cause?: unknown }).cause ?? '')}` : String(error);
  const host = hostOf(ctx.baseUrl);
  if (/ERR_CONNECTION_REFUSED|ECONNREFUSED|ERR_ADDRESS_UNREACHABLE|EHOSTUNREACH|ENETUNREACH|ERR_CONNECTION_RESET|ECONNRESET|ERR_EMPTY_RESPONSE/.test(message)) {
    return new AiError(
      'unreachable',
      ctx.kind === 'lmstudio'
        ? `LM Studio is not answering at ${host}. Open LM Studio, start the server in the Developer tab (or run "lms server start"), then check again.`
        : `Nothing is answering at ${host}. Make sure ${ctx.name} is running and the address is right.`,
    );
  }
  if (/ERR_NAME_NOT_RESOLVED|ENOTFOUND|EAI_AGAIN/.test(message)) {
    return new AiError('not-found-host', `The address ${host} could not be found. Check the server address, and that your private network (for example Tailscale) is connected.`);
  }
  if (/ERR_CONNECTION_TIMED_OUT|ETIMEDOUT|ERR_TIMED_OUT/.test(message)) {
    return new AiError('timeout', `The connection to ${host} timed out. Check that the server is running and reachable.`);
  }
  if (/ERR_CERT_|ERR_SSL_|CERT_|certificate/i.test(message)) {
    return new AiError('tls', `The certificate of ${host} is not trusted, so Aether did not connect. Aether never skips certificate checks.`);
  }
  if (/ERR_INTERNET_DISCONNECTED/.test(message)) return new AiError('unreachable', 'This computer is offline.');
  return new AiError('unknown', message.trim().slice(0, SNIPPET) || 'The request failed.');
}
