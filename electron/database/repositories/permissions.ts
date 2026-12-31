import type { ProfileContext } from '../profile-context';
import * as check from '../validate';

/** Các quyền người dùng quản lý được cho từng website. "popups" là cửa sổ bật lên. */
export const SITE_PERMISSIONS = [
  'camera',
  'microphone',
  'geolocation',
  'notifications',
  'popups',
  'clipboard-read',
  'midi',
  'display-capture',
] as const;

export type SitePermission = (typeof SITE_PERMISSIONS)[number];
export type PermissionDecision = 'allow' | 'deny';

export interface SitePermissionRecord {
  origin: string;
  permission: SitePermission;
  decision: PermissionDecision;
  updatedAt: number;
}

export class PermissionsRepository {
  readonly #ctx: ProfileContext;

  constructor(ctx: ProfileContext) {
    this.#ctx = ctx;
  }

  /** 'ask' nghĩa là chưa có quyết định: phải hỏi người dùng, không được tự cấp. */
  get(site: string, permission: SitePermission): PermissionDecision | 'ask' {
    const row = this.#ctx.db.get<{ decision: PermissionDecision }>(
      `SELECT decision FROM site_permissions
       WHERE profile_id = $profile AND origin = $origin AND permission = $permission`,
      this.#key(site, permission),
    );
    return row?.decision ?? 'ask';
  }

  /** 'ask' xóa quyết định đã lưu. */
  set(site: string, permission: SitePermission, decision: PermissionDecision | 'ask'): void {
    const key = this.#key(site, permission);
    if (check.oneOf(decision, ['allow', 'deny', 'ask'], 'Quyết định') === 'ask') {
      this.#ctx.db.run(
        `DELETE FROM site_permissions
         WHERE profile_id = $profile AND origin = $origin AND permission = $permission`,
        key,
      );
      return;
    }
    this.#ctx.db.run(
      `INSERT INTO site_permissions (profile_id, origin, permission, decision, updated_at)
       VALUES ($profile, $origin, $permission, $decision, $now)
       ON CONFLICT DO UPDATE SET decision = excluded.decision, updated_at = excluded.updated_at`,
      { ...key, decision, now: this.#ctx.now() },
    );
  }

  list(filter: { site?: string; permission?: SitePermission } = {}): SitePermissionRecord[] {
    return this.#ctx.db
      .all<{ origin: string; permission: SitePermission; decision: PermissionDecision; updated_at: number }>(
        `SELECT * FROM site_permissions
         WHERE profile_id = $profile AND ($origin IS NULL OR origin = $origin)
           AND ($permission IS NULL OR permission = $permission)
         ORDER BY origin, permission`,
        {
          profile: this.#ctx.profileId,
          origin: filter.site === undefined ? null : check.origin(filter.site),
          permission:
            filter.permission === undefined
              ? null
              : check.oneOf(filter.permission, SITE_PERMISSIONS, 'Quyền'),
        },
      )
      .map((row) => ({
        origin: row.origin,
        permission: row.permission,
        decision: row.decision,
        updatedAt: row.updated_at,
      }));
  }

  /** Xóa mọi quyết định của một website, hoặc của tất cả nếu không truyền gì. */
  reset(site?: string): number {
    return this.#ctx.db.run(
      'DELETE FROM site_permissions WHERE profile_id = $profile AND ($origin IS NULL OR origin = $origin)',
      { profile: this.#ctx.profileId, origin: site === undefined ? null : check.origin(site) },
    ).changes;
  }

  #key(site: string, permission: SitePermission) {
    return {
      profile: this.#ctx.profileId,
      origin: check.origin(site),
      permission: check.oneOf(permission, SITE_PERMISSIONS, 'Quyền'),
    };
  }
}
