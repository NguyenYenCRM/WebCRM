import { useCallback } from 'react';
import type { Preferences } from '../../../shared/settings';
import { useLibrary } from '../../hooks/useLibrary';
import { usePreference } from '../../stores/preferences';

type Id = Preferences['newTab.background'];

/** `dark`: nền tối nên chữ trên đó luôn dùng màu sáng. */
export const BACKGROUND_STYLES: Record<Id, { label: string; dark: boolean; css: string }> = {
  default: { label: 'Mặc định', dark: false, css: 'var(--chrome)' },
  dawn: { label: 'Bình minh', dark: false, css: 'linear-gradient(160deg, #fdf1e3 0%, #fbdcd3 55%, #e3dcf5 100%)' },
  sea: { label: 'Biển đêm', dark: true, css: 'linear-gradient(170deg, #0b2a4a 0%, #0f4c6e 60%, #11616f 100%)' },
  forest: { label: 'Rừng sâu', dark: true, css: 'linear-gradient(165deg, #0d2b22 0%, #17443a 60%, #2a5142 100%)' },
  night: { label: 'Bầu trời đêm', dark: true, css: 'linear-gradient(180deg, #0a0e23 0%, #1b1d45 65%, #3a2a55 100%)' },
  image: { label: 'Ảnh của bạn', dark: true, css: '#1e293b' }
};

export function useBackground(): { dark: boolean; style: { background: string } } {
  const id = usePreference('newTab.background');
  const load = useCallback(() => (id === 'image' ? window.webcrm.settings.backgroundImage() : Promise.resolve(null)), [id]);
  const image = useLibrary('newtab', load);
  const { dark, css } = BACKGROUND_STYLES[id];
  const shade = 'linear-gradient(rgb(15 23 42 / 0.45), rgb(15 23 42 / 0.45))';
  return { dark, style: { background: id === 'image' && image ? `${shade}, url("${image}") center / cover` : css } };
}

const MAX_SIDE = 2560;
const MAX_LENGTH = 980_000;

/** Thu nhỏ và nén ảnh ngay trong giao diện; ảnh gốc không bị sao chép hay thay đổi. */
export async function compressImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Không đọc được ảnh này. Hãy chọn ảnh JPEG, PNG hoặc WebP.');
  });
  const canvas = document.createElement('canvas');
  for (let side = MAX_SIDE; side >= 640; side = Math.round(side * 0.75)) {
    const ratio = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.7]) {
      const data = canvas.toDataURL('image/jpeg', quality);
      if (data.length <= MAX_LENGTH) return data;
    }
  }
  throw new Error('Ảnh này quá lớn. Hãy chọn ảnh khác.');
}
