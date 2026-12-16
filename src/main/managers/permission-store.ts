import type { PermissionDecision, PermissionRecord } from '@shared/types';
import type { AppDatabase } from '../db/database';

/** Persistent per-origin permission decisions. */
export class PermissionStore {
  constructor(private readonly db: AppDatabase) {}

  get(origin: string, permission: string): PermissionDecision {
    const row = this.db.get<{ decision: PermissionDecision }>(
      'SELECT decision FROM permissions WHERE origin = ? AND permission = ?',
      origin,
      permission,
    );
    return row?.decision ?? 'ask';
  }

  set(origin: string, permission: string, decision: PermissionDecision): void {
    if (decision === 'ask') {
      this.db.run('DELETE FROM permissions WHERE origin = ? AND permission = ?', origin, permission);
      return;
    }
    this.db.run(
      `INSERT INTO permissions (origin, permission, decision, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(origin, permission) DO UPDATE SET decision = excluded.decision, updated_at = excluded.updated_at`,
      origin,
      permission,
      decision,
      Date.now(),
    );
  }

  list(): PermissionRecord[] {
    return this.db
      .all<{ origin: string; permission: string; decision: PermissionDecision; updated_at: number }>(
        'SELECT * FROM permissions ORDER BY origin, permission',
      )
      .map((r) => ({ origin: r.origin, permission: r.permission, decision: r.decision, updatedAt: r.updated_at }));
  }

  clear(origin: string | null): void {
    if (origin) this.db.run('DELETE FROM permissions WHERE origin = ?', origin);
    else this.db.run('DELETE FROM permissions');
  }
}
