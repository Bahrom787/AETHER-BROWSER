/**
 * Profiles map to separate Chromium sessions ("persist:profile-<id>"): cookies, storage,
 * cache and permissions of one profile never leak into another. The browser UI itself uses
 * the default session, so websites never share storage with privileged app code.
 */
import { session, type Session } from 'electron';
import type { CertificateSummary } from '@shared/types';
import { installProtocol } from '../protocol';
import type { DownloadManager } from './download-manager';
import type { PermissionManager } from './permission-manager';
import type { SettingsManager } from './settings-manager';

export function partitionFor(profileId: string): string {
  return `persist:profile-${profileId.replace(/[^a-zA-Z0-9-]/g, '')}`;
}

/** Removes the "Electron/x" and app tokens so sites treat the browser like regular Chrome. */
export function cleanUserAgent(ua: string): string {
  return ua
    .replace(/\s?Electron\/\S+/g, '')
    .replace(/\s?aether-browser\/\S+/gi, '')
    .replace(/\s?Aether Browser\/\S+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export class SessionManager {
  private configured = new Map<string, Session>();
  /** Last certificate seen per host, collected while Chromium verifies it (verification is unchanged). */
  private certificates = new Map<string, CertificateSummary>();
  private onSessionCreated: ((session: Session, profileId: string) => void)[] = [];

  constructor(
    private readonly settings: SettingsManager,
    private readonly permissions: PermissionManager,
    private readonly downloads: DownloadManager,
  ) {}

  whenCreated(listener: (session: Session, profileId: string) => void): void {
    this.onSessionCreated.push(listener);
    for (const [id, ses] of this.configured) listener(ses, id);
  }

  get(profileId: string): Session {
    const existing = this.configured.get(profileId);
    if (existing) return existing;
    const ses = session.fromPartition(partitionFor(profileId), { cache: true });
    this.configure(ses, profileId);
    this.configured.set(profileId, ses);
    for (const listener of this.onSessionCreated) listener(ses, profileId);
    return ses;
  }

  all(): Session[] {
    return [...this.configured.values()];
  }

  /** Which profile a session belongs to, or null for sessions Aether did not create. */
  profileOf(ses: Session): string | null {
    for (const [id, s] of this.configured) if (s === ses) return id;
    return null;
  }

  private configure(ses: Session, profileId: string): void {
    installProtocol(ses);
    this.permissions.install(ses, profileId);
    this.downloads.install(ses);
    ses.setUserAgent(cleanUserAgent(ses.getUserAgent()));

    // Keep Chromium's own certificate verification (-3) and only remember what it saw,
    // so the page info panel can show the certificate.
    ses.setCertificateVerifyProc((request, callback) => {
      const cert = request.certificate;
      if (cert) {
        this.certificates.set(request.hostname, {
          subject: cert.subjectName,
          issuer: cert.issuerName,
          validFrom: cert.validStart * 1000,
          validTo: cert.validExpiry * 1000,
          fingerprint: cert.fingerprint,
        });
      }
      callback(-3);
    });

    // Global Privacy Control signal (opt-out of sale/sharing), on by default.
    ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
      if (this.settings.get().privacy.sendGlobalPrivacyControl) {
        details.requestHeaders['Sec-GPC'] = '1';
      }
      callback({ requestHeaders: details.requestHeaders });
    });

    ses.setSpellCheckerEnabled(true);
  }

  certificateFor(hostname: string): CertificateSummary | null {
    return this.certificates.get(hostname) ?? null;
  }

  async clearData(profileId: string, what: ('cookies' | 'cache' | 'storage')[]): Promise<void> {
    const ses = this.get(profileId);
    if (what.includes('cache')) await ses.clearCache();
    const storages: ('cookies' | 'filesystem' | 'indexdb' | 'localstorage' | 'shadercache' | 'serviceworkers' | 'cachestorage')[] = [];
    if (what.includes('cookies')) storages.push('cookies');
    if (what.includes('storage')) storages.push('filesystem', 'indexdb', 'localstorage', 'serviceworkers', 'cachestorage', 'shadercache');
    if (storages.length) await ses.clearStorageData({ storages });
  }
}
