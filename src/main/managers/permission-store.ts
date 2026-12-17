import type { PermissionDecision, PermissionRecord } from '@shared/types';
import type { AppDatabase } from '../db/database';

/** Persistent site permission decisions, kept separately for each profile. */
export class PermissionStore {
  constructor(private readonly db: AppDatabase) {}

  get(origin: string, permission: string, profileId = 'default'): PermissionDecision {
    const row = this.db.get<{ decision: PermissionDecision }>(
      'SELECT decision FROM permissions WHERE profile_id = ? AND origin = ? AND permission = ?',
      profileId,
      origin,
      permission,
    );
    return row?.decision ?? 'ask';
  }

  set(origin: string, permission: string, decision: PermissionDecision, profileId = 'default'): void {
    if (decision === 'ask') {
      this.db.run('DELETE FROM permissions WHERE profile_id = ? AND origin = ? AND permission = ?', profileId, origin, permission);
      return;
    }
    this.db.run(
      `INSERT INTO permissions (profile_id, origin, permission, decision, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(profile_id, origin, permission) DO UPDATE SET decision = excluded.decision, updated_at = excluded.updated_at`,
      profileId,
      origin,
      permission,
      decision,
      Date.now(),
    );
  }

  list(profileId = 'default'): PermissionRecord[] {
    return this.db
      .all<{ origin: string; permission: string; decision: PermissionDecision; updated_at: number }>(
        'SELECT * FROM permissions WHERE profile_id = ? ORDER BY origin, permission',
        profileId,
      )
      .map((r) => ({ origin: r.origin, permission: r.permission, decision: r.decision, updatedAt: r.updated_at }));
  }

  clear(origin: string | null, profileId = 'default'): void {
    if (origin) this.db.run('DELETE FROM permissions WHERE profile_id = ? AND origin = ?', profileId, origin);
    else this.db.run('DELETE FROM permissions WHERE profile_id = ?', profileId);
  }
}
