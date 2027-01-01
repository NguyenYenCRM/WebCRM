import { readFileSync, statSync } from 'node:fs';
import { nativeImage, session } from 'electron';
import type { AccountPhoto } from '../../shared/sync/api';
import type { ProfileStore } from '../database';
import { findBrowsers } from './tools/import-browsers';

const KEY = 'sync.photo';
const SIZE = 96;
const MAX_BYTES = 20_000_000;
const TIMEOUT_MS = 15_000;

interface Saved extends AccountPhoto {
  email: string;
}

/** Cắt vuông ở giữa và thu nhỏ; null là không đọc được ảnh. */
function toAvatar(bytes: Buffer): string | null {
  const image = nativeImage.createFromBuffer(bytes);
  if (image.isEmpty()) return null;
  const { width, height } = image.getSize();
  const side = Math.min(width, height);
  return image.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side })
    .resize({ width: SIZE, height: SIZE, quality: 'best' }).toDataURL();
}

function readAvatar(file: string): string | null {
  return statSync(file).size > MAX_BYTES ? null : toAvatar(readFileSync(file));
}

/** Địa chỉ ảnh nằm trong phần tài khoản mà người dùng sửa được, nên chỉ nhận đúng nơi Google để ảnh. */
function isGooglePhoto(url: string): boolean {
  return URL.canParse(url) && new URL(url).protocol === 'https:' && new URL(url).hostname.endsWith('.googleusercontent.com');
}

async function download(url: string): Promise<string | null> {
  const response = await session.fromPartition('webcrm-sync').fetch(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
  return response.ok && Number(response.headers.get('content-length') ?? 0) <= MAX_BYTES ? toAvatar(Buffer.from(await response.arrayBuffer())) : null;
}

/** Ảnh chủ tài khoản của một hồ sơ, giữ trên máy để không có mạng vẫn hiện. */
export class AccountPhotos {
  constructor(private readonly settings: ProfileStore['settings']) {}

  of(email: string): AccountPhoto | null {
    const saved = this.settings.get<Saved | null>(KEY, null);
    return saved?.email === email ? { image: saved.image, chosen: saved.chosen } : null;
  }

  choose(email: string, file: string): void {
    const image = readAvatar(file);
    if (!image) throw new Error('Không đọc được ảnh này. Hãy chọn ảnh PNG hoặc JPG nhỏ hơn 20 MB.');
    this.save({ email, image, chosen: true });
  }

  forget(): void {
    this.settings.reset(KEY);
  }

  /** Tìm ảnh của đúng email này: Google đưa kèm khi đăng nhập, rồi tới trình duyệt trên máy. Không ném lỗi; true là ảnh vừa đổi. */
  async find(email: string, url?: string): Promise<boolean> {
    const before = this.of(email);
    if (before?.chosen) return false;
    const image = (url && isGooglePhoto(url) ? await download(url).catch(() => null) : null) ?? this.fromBrowsers(email);
    // Trong lúc tải, người dùng có thể đã tự chọn ảnh.
    if (!image || image === before?.image || this.of(email)?.chosen) return false;
    this.save({ email, image, chosen: false });
    return true;
  }

  private fromBrowsers(email: string): string | null {
    const wanted = email.toLowerCase();
    for (const { photos } of findBrowsers().sort((a, b) => b.usedAt - a.usedAt)) {
      for (const photo of photos.filter((p) => p.email === wanted)) {
        try {
          const image = readAvatar(photo.file);
          if (image) return image;
        } catch {
          // Trình duyệt kia đang ghi file, hoặc không cho đọc: thử ảnh khác.
        }
      }
    }
    return null;
  }

  private save(photo: Saved): void {
    this.settings.set(KEY, photo);
  }
}
