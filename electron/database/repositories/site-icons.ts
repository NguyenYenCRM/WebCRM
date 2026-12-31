import type { ProfileContext } from '../profile-context';

const MAX_ICON = 100_000;

/** Chỉ giữ ảnh dạng data:, và chỉ cho website còn trong lịch sử (HistoryRepository dọn khi xóa). */
export class SiteIconsRepository {
  readonly #ctx: ProfileContext;
  readonly #readOnly: boolean;

  constructor(ctx: ProfileContext, readOnly = false) {
    this.#ctx = ctx;
    this.#readOnly = readOnly;
  }

  get(host: string): string | null {
    return this.#ctx.db.get<{ icon: string }>(
      'SELECT icon FROM site_icons WHERE profile_id = $profile AND host = $host',
      { profile: this.#ctx.profileId, host },
    )?.icon ?? null;
  }

  set(host: string, icon: string): void {
    if (this.#readOnly || !host || icon.length > MAX_ICON || !/^data:image\//i.test(icon)) return;
    this.#ctx.db.run(
      `INSERT INTO site_icons (profile_id, host, icon) VALUES ($profile, $host, $icon)
       ON CONFLICT DO UPDATE SET icon = excluded.icon`,
      { profile: this.#ctx.profileId, host, icon },
    );
  }
}
