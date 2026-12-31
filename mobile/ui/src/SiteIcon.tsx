import { Globe } from 'lucide-react';
import { useState } from 'react';
import { hostOf } from './model';

/** Biểu tượng lấy từ chính website; không có thì hiện chữ cái đầu của tên miền. */
export function SiteIcon({ url, small }: { url: string; small?: boolean }) {
  const [failed, setFailed] = useState('');
  const host = hostOf(url);
  const src = url.startsWith('https:') ? `${new URL(url).origin}/favicon.ico` : '';
  return (
    <span className={`site-icon ${small ? 'small' : ''}`} aria-hidden>
      {!url ? <Globe size={16} /> : src && failed !== src ? <img key={src} src={src} alt="" loading="lazy" onError={() => setFailed(src)} /> : host.charAt(0).toUpperCase()}
    </span>
  );
}
