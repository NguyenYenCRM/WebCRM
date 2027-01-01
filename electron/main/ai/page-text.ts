import type { WebContents } from 'electron';

export interface PageText {
  title: string;
  url: string;
  text: string;
  /** Trang dài hơn mức gửi được. */
  cut: boolean;
}

/** Ngoài thế giới của trang, nên mã của website không sửa được câu trả lời của các hàm dùng ở đây. */
const WORLD = 1207;
const TIMEOUT_MS = 4000;

/** Chữ người đọc nhìn thấy; không gồm những gì đang gõ trong ô nhập. Ưu tiên phần bài viết nếu nó chiếm phần lớn trang. */
export function readText(): string {
  const all = document.body ? document.body.innerText : '';
  const parts = Array.from(document.querySelectorAll<HTMLElement>('article, main, [role=main]')).slice(0, 50).map((e) => e.innerText || '');
  const best = parts.reduce((a, b) => (b.length > a.length ? b : a), '');
  return (best.length >= all.length / 2 && best.length > 500 ? best : all).slice(0, 400000);
}
/** Hàm trên được chuyển thành chữ rồi đưa vào trang. */
const READ = `(${readText.toString()})()`;


export function tidy(text: string, limit: number): { text: string; cut: boolean } {
  const clean = text.replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text: clean.slice(0, limit), cut: clean.length > limit };
}

export async function readPage(contents: WebContents, limit: number): Promise<PageText> {
  const timeout = new Promise<null>((done) => setTimeout(done, TIMEOUT_MS, null));
  const raw: unknown = await Promise.race([contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: READ }]).catch(() => null), timeout]);
  return pageText(raw, contents.getTitle(), contents.getURL(), limit);
}

export function pageText(raw: unknown, title: string, url: string, limit: number): PageText {
  const { text, cut } = tidy(typeof raw === 'string' ? raw : '', limit);
  if (!text) throw new Error('Không đọc được chữ trên trang này. File PDF và trang chỉ có hình chưa gửi được cho AI.');
  return { title: title.slice(0, 300), url, text, cut };
}
