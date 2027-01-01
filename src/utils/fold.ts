/** So chữ không phân biệt hoa thường và dấu tiếng Việt. */
export const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
