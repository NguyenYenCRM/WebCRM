/** Đọc nội dung trả về nhưng dừng ngay khi vượt quá `limit` byte. */
export async function readLimited(response: Response, limit: number): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.byteLength;
    if (size > limit) {
      void reader.cancel();
      throw new Error('Dữ liệu quá lớn');
    }
    chunks.push(value);
  }
}
