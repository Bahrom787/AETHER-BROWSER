/**
 * Site permissions. Every request from a website is checked against the stored decision for
 * its origin; unknown requests are shown to the user as a prompt in the browser UI.
 * Nothing is granted silently except harmless capabilities (sanitized clipboard writes,
 * fullscreen, pointer lock) that the user can always leave with Esc.
 */
import { randomUUID } from 'node:crypto';
import { desktopCapturer, type Session, type WebContents } from 'electron';
import type { PermissionPrompt } from '@shared/types';
import { originOf } from '@shared/url';
import type { Broadcaster } from '../broadcaster';
import type { PermissionStore } from './permission-store';

const AUTO_ALLOW = new Set(['clipboard-sanitized-write', 'fullscreen', 'pointerLock', 'keyboardLock', 'window-management']);
const ASKABLE = new Set([
  'media',
  'geolocation',
  'notifications',
  'midi',
  'midiSysex',
  'clipboard-read',
  'display-capture',
  'idle-detection',
  'openExternal',
  'speaker-selection',
  'storage-access',
  'top-level-storage-access',
]);

interface Pending {
  prompt: PermissionPrompt;
  profileId: string;
  resolve: (granted: boolean) => void;
  timer: NodeJS.Timeout;
}

export class PermissionManager {
  private pending = new Map<string, Pending>();

  constructor(
    private readonly store: PermissionStore,
    private readonly broadcaster: Broadcaster,
    private readonly tabIdOf: (contents: WebContents) => string | null,
  ) {}

  /** Storage key: media requests are stored per device kind so camera and microphone are separate. */
  static key(permission: string, mediaTypes: string[] = []): string {
    if (permission === 'media' && mediaTypes.length) return `media:${[...mediaTypes].sort().join('+')}`;
    return permission;
  }

  /** Installs the handlers on one profile's session; decisions are stored for that profile. */
  install(session: Session, profileId = 'default'): void {
    session.setPermissionRequestHandler((contents, permission, callback, details) => {
      const requestingUrl = (details as { requestingUrl?: string }).requestingUrl ?? contents?.getURL() ?? '';
      const mediaTypes = ((details as { mediaTypes?: string[] }).mediaTypes ?? []).filter(Boolean);
      void this.decide(profileId, contents, permission, requestingUrl, mediaTypes, (details as { externalURL?: string }).externalURL).then(callback);
    });

    session.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
      if (AUTO_ALLOW.has(permission)) return true;
      const origin = originOf(requestingOrigin);
      if (!origin) return false;
      if (permission === 'media') {
        return this.store.get(origin, 'media:audio+video', profileId) === 'allow';
      }
      return this.store.get(origin, permission, profileId) === 'allow';
    });

    // Screen sharing needs an explicit source. We ask first, then share the primary screen
    // (or let macOS show its own picker when available).
    session.setDisplayMediaRequestHandler(
      (request, callback) => {
        const contents = request.frame ? (request.frame as unknown as { top?: { url?: string } }) : null;
        const url = request.securityOrigin || contents?.top?.url || '';
        void this.decide(profileId, null, 'display-capture', url, ['screen']).then(async (granted) => {
          if (!granted) return callback({});
          const sources = await desktopCapturer.getSources({ types: ['screen'] });
          const first = sources[0];
          callback(first ? { video: first } : {});
        });
      },
      { useSystemPicker: true },
    );
  }

  private async decide(
    profileId: string,
    contents: WebContents | null,
    permission: string,
    requestingUrl: string,
    mediaTypes: string[],
    externalUrl?: string,
  ): Promise<boolean> {
    if (AUTO_ALLOW.has(permission)) return true;
    // Internal pages never need device permissions.
    if (requestingUrl.startsWith('aether://')) return false;
    const origin = originOf(requestingUrl);
    if (!origin || !ASKABLE.has(permission)) return false;
    // Powerful features need a secure context; Chromium enforces this too, we double check.
    if (origin.startsWith('http://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) && permission !== 'openExternal') {
      return false;
    }
    const key = PermissionManager.key(permission, mediaTypes);
    const stored = this.store.get(origin, key, profileId);
    if (stored === 'allow') return true;
    if (stored === 'deny') return false;

    const prompt: PermissionPrompt = {
      id: randomUUID(),
      tabId: contents ? this.tabIdOf(contents) : null,
      origin,
      permission: permission === 'openExternal' && externalUrl ? `openExternal:${safeScheme(externalUrl)}` : permission,
      mediaTypes,
    };
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => this.resolve(prompt.id, false, false), 60_000);
      this.pending.set(prompt.id, { prompt, profileId, resolve, timer });
      this.broadcaster.toUi('permission:prompt', prompt);
    });
  }

  respond(promptId: string, decision: 'allow' | 'deny', remember: boolean): void {
    this.resolve(promptId, decision === 'allow', remember);
  }

  private resolve(promptId: string, granted: boolean, remember: boolean): void {
    const entry = this.pending.get(promptId);
    if (!entry) return;
    this.pending.delete(promptId);
    clearTimeout(entry.timer);
    if (remember) {
      const base = entry.prompt.permission.startsWith('openExternal:') ? entry.prompt.permission : entry.prompt.permission;
      this.store.set(entry.prompt.origin, PermissionManager.key(base, entry.prompt.mediaTypes), granted ? 'allow' : 'deny', entry.profileId);
    }
    entry.resolve(granted);
    this.broadcaster.toUi('permission:resolved', promptId);
  }

  /** Denies every open prompt of a tab, e.g. when it navigates away or closes. */
  cancelForTab(tabId: string): void {
    for (const [id, entry] of this.pending) if (entry.prompt.tabId === tabId) this.resolve(id, false, false);
  }

  pendingPrompts(): PermissionPrompt[] {
    return [...this.pending.values()].map((p) => p.prompt);
  }
}

function safeScheme(url: string): string {
  try {
    return new URL(url).protocol.replace(':', '');
  } catch {
    return 'unknown';
  }
}
