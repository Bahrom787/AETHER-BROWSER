/**
 * Provider metadata shared by the AI settings screens and the main-process adapters.
 */
import type { AiProviderKind } from './settings';

export const AI_PROVIDER_KINDS: { kind: AiProviderKind; name: string; hint: string }[] = [
  { kind: 'openrouter', name: 'OpenRouter', hint: 'One key for many hosted models.' },
  { kind: 'openai', name: 'OpenAI', hint: 'Requires an OpenAI API key.' },
  { kind: 'anthropic', name: 'Anthropic', hint: 'Requires an Anthropic API key.' },
  { kind: 'gemini', name: 'Google Gemini', hint: 'Requires a Gemini API key.' },
  { kind: 'ollama', name: 'Ollama', hint: 'Local models. Nothing leaves your computer.' },
  { kind: 'lmstudio', name: 'LM Studio', hint: 'Local server started from LM Studio.' },
  { kind: 'openai-compatible', name: 'OpenAI-compatible', hint: 'Any server that speaks the OpenAI chat API.' },
];

export const DEFAULT_BASE_URLS: Record<AiProviderKind, string> = {
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  anthropic: 'https://api.anthropic.com',
  gemini: 'https://generativelanguage.googleapis.com',
  ollama: 'http://localhost:11434/v1',
  lmstudio: 'http://localhost:1234/v1',
  'openai-compatible': 'http://localhost:8000/v1',
};

export const KEY_REQUIRED: Record<AiProviderKind, boolean> = {
  openai: true,
  openrouter: true,
  anthropic: true,
  gemini: true,
  ollama: false,
  lmstudio: false,
  'openai-compatible': false,
};

/** Providers that run on this computer: page content sent to them does not leave the device. */
export function isLocalBaseUrl(raw: string): boolean {
  try {
    const host = new URL(raw).hostname;
    return ['localhost', '127.0.0.1', '[::1]'].includes(host) || host.endsWith('.local');
  } catch {
    return false;
  }
}
