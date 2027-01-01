/** Sao lưu, khôi phục và xuất dữ liệu. Preload nạp file này. */
export const BACKUP_CHANNELS = {
  save: 'webcrm:backup-save',
  restore: 'webcrm:backup-restore',
  exportHistory: 'webcrm:history-export'
} as const;

/** Mỗi lệnh trả về câu để hiện cho người dùng; null khi họ đã hủy. */
export interface BackupApi {
  backup: {
    save(): Promise<string | null>;
    /** Ứng dụng tự đóng và mở lại để dùng dữ liệu cũ. */
    restore(): Promise<string | null>;
    exportHistory(): Promise<string | null>;
  };
}
