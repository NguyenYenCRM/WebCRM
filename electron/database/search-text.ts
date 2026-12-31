/** Bỏ dấu và viết thường, để gõ "trinh duyet" vẫn tìm ra "Trình duyệt". */
export function normalizeForSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/đ/g, 'd');
}

/** Nội dung của cột search_text: tiêu đề và địa chỉ, kể cả bản đã giải mã %xx. */
export function searchTextFor(title: string, address: string): string {
  let readable = address;
  try {
    readable = decodeURI(address);
  } catch {
    // Địa chỉ có %xx sai chuẩn: dùng nguyên bản.
  }
  const parts = readable === address ? [title, address] : [title, readable, address];
  return normalizeForSearch(parts.join('\n'));
}

/** Mỗi từ trong ô tìm kiếm thành một mẫu LIKE; kết quả phải khớp tất cả các từ. */
export function likePatterns(query: string): string[] {
  return normalizeForSearch(query)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 10)
    .map((word) => `%${escapeLike(word)}%`);
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}
