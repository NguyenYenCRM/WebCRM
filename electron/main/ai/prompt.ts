import type { PageText } from './page-text';

/** Lời nhờ và nội dung trang, để người dùng tự dán vào trang AI. */
export function pagePrompt({ title, url, text, cut }: PageText): string {
  return `Hãy tóm tắt trang web này bằng tiếng Việt, ngắn gọn.\n\nTiêu đề: ${title}\nĐịa chỉ: ${url}${cut ? '\n(Trang dài, chỉ có phần đầu.)' : ''}\n\n${text}`;
}
