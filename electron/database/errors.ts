export type DataErrorCode =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'CORRUPT'
  | 'NEWER_VERSION'
  | 'BUSY'
  | 'DISK_FULL'
  | 'READONLY'
  | 'CLOSED'
  | 'UNKNOWN';

/** Lỗi duy nhất mà lớp dữ liệu ném ra. `code` ổn định để giao diện chọn thông báo. */
export class DataError extends Error {
  readonly code: DataErrorCode;

  constructor(code: DataErrorCode, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'DataError';
    this.code = code;
  }
}

/** Đổi lỗi SQLite sang DataError. Mã lấy từ https://sqlite.org/rescode.html */
export function toDataError(error: unknown): DataError {
  if (error instanceof DataError) return error;
  const e = error as { errcode?: number; code?: string; message?: string };
  const message = e?.message ?? String(error);
  // 8 bit thấp là mã chính, phần trên là mã mở rộng.
  switch (typeof e?.errcode === 'number' ? e.errcode & 0xff : -1) {
    case 5:
    case 6:
      return new DataError('BUSY', 'Cơ sở dữ liệu đang bận, hãy thử lại.', error);
    case 8:
      return new DataError('READONLY', 'Không có quyền ghi vào cơ sở dữ liệu.', error);
    case 11:
    case 26:
      return new DataError('CORRUPT', 'File cơ sở dữ liệu bị hỏng.', error);
    case 13:
      return new DataError('DISK_FULL', 'Ổ đĩa đã đầy, không lưu được dữ liệu.', error);
    case 19:
      return new DataError('CONFLICT', `Dữ liệu vi phạm ràng buộc: ${message}`, error);
    default:
      if (e?.code === 'ERR_INVALID_STATE') {
        return new DataError('CLOSED', 'Cơ sở dữ liệu đã đóng.', error);
      }
      return new DataError('UNKNOWN', message, error);
  }
}
