import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

interface Tasks {
  /** Thư mục của hồ sơ đã xóa. */
  folders: string[];
  /** Hồ sơ cần quên mức thu phóng của từng website. */
  zoom: string[];
}

/** Những việc dọn dẹp chỉ làm được khi Chromium chưa mở thư mục của hồ sơ, tức lúc khởi động. */
export class PendingCleanup {
  private file: string;

  constructor(private userData: string) {
    this.file = join(userData, 'pending-cleanup.json');
  }

  add(task: keyof Tasks, folder: string): void {
    const tasks = this.read();
    writeFileSync(this.file, JSON.stringify({ ...tasks, [task]: [...new Set([...tasks[task], folder])] }));
  }

  run(): void {
    if (!existsSync(this.file)) return;
    try {
      const { folders, zoom } = this.read();
      for (const name of folders) rmSync(join(this.userData, 'Partitions', name), { recursive: true, force: true });
      for (const name of zoom) if (!folders.includes(name)) this.forgetZoom(join(this.userData, 'Partitions', name, 'Preferences'));
      rmSync(this.file);
    } catch (error) {
      console.error('[webcrm] Chưa dọn hết dữ liệu cũ:', error);
    }
  }

  private forgetZoom(file: string): void {
    if (!existsSync(file)) return;
    const prefs = JSON.parse(readFileSync(file, 'utf8')) as { partition?: { per_host_zoom_levels?: unknown } };
    if (!prefs.partition?.per_host_zoom_levels) return;
    delete prefs.partition.per_host_zoom_levels;
    writeFileSync(file, JSON.stringify(prefs));
  }

  /** Chỉ nhận tên thư mục do WebCRM đặt, để file bị sửa cũng không xóa nhầm chỗ khác. */
  private read(): Tasks {
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Record<string, unknown>;
      const names = (value: unknown): string[] =>
        Array.isArray(value) ? value.filter((n): n is string => typeof n === 'string' && /^profile-[\w-]+$/.test(n)) : [];
      return { folders: names(raw['folders']), zoom: names(raw['zoom']) };
    } catch {
      return { folders: [], zoom: [] };
    }
  }
}
