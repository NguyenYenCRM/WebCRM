/** Mở gói tiện ích .crx và .zip. Mọi thứ trong gói đều là dữ liệu không đáng tin. */
import { createHash, createPublicKey, verify } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';

export type Files = Map<string, Buffer>;
export const MAX_FILES = 20_000;
export const MAX_BYTES = 400 * 1024 * 1024;
const BROKEN = 'Gói tiện ích bị hỏng.';

/** Đường dẫn tương đối sạch, hoặc null nếu nó muốn thoát ra ngoài thư mục. */
export function safePath(name: string): string | null {
  const parts = name.replaceAll('\\', '/').split('/').filter((p) => p !== '' && p !== '.');
  const bad = name.startsWith('/') || parts.length === 0 || parts.some((p) => p === '..' || /[\0-\x1f:*?"<>|]/.test(p) || /[. ]$/.test(p));
  return bad ? null : parts.join('/');
}

export function readZip(zip: Buffer): Files {
  // Phần kết của zip nằm ở cuối, sau nó chỉ có thể là ghi chú tối đa 64 KB.
  let end = zip.length - 22;
  while (end >= 0 && end >= zip.length - 65_557 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0 || zip.readUInt32LE(end) !== 0x06054b50) throw new Error(BROKEN);
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  if (count === 0xffff || at === 0xffffffff || count > MAX_FILES) throw new Error('Gói tiện ích quá lớn.');
  const files: Files = new Map();
  let total = 0;
  try {
    for (let i = 0; i < count; i++) {
      if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error(BROKEN);
      const flags = zip.readUInt16LE(at + 8);
      const method = zip.readUInt16LE(at + 10);
      const packed = zip.readUInt32LE(at + 20);
      const size = zip.readUInt32LE(at + 24);
      const nameLength = zip.readUInt16LE(at + 28);
      const local = zip.readUInt32LE(at + 42);
      const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
      at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
      if (name.endsWith('/')) continue;
      const path = safePath(name);
      if (!path || flags & 1 || (method !== 0 && method !== 8) || zip.readUInt32LE(local) !== 0x04034b50) throw new Error(BROKEN);
      total += size;
      if (total > MAX_BYTES) throw new Error('Gói tiện ích quá lớn.');
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const body = zip.subarray(start, start + packed);
      const data = method === 0 ? Buffer.from(body) : inflateRawSync(body, { maxOutputLength: Math.max(size, 1) });
      if (data.length !== size) throw new Error(BROKEN);
      files.set(path, data);
    }
  } catch (error) {
    throw error instanceof Error && error.message.startsWith('Gói') ? error : new Error(BROKEN);
  }
  return files;
}

/** Các trường có độ dài (kiểu 2) của một thông điệp protobuf; CRX chỉ dùng kiểu này. */
function fields(data: Buffer): { id: number; value: Buffer }[] {
  const found: { id: number; value: Buffer }[] = [];
  let at = 0;
  const varint = (): number => {
    for (let value = 0, shift = 0; shift < 35; shift += 7) {
      const byte = data[at++];
      if (byte === undefined) break;
      value += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80) return value;
    }
    throw new Error(BROKEN);
  };
  while (at < data.length) {
    const tag = varint();
    const length = varint();
    if ((tag & 7) !== 2 || at + length > data.length) throw new Error(BROKEN);
    found.push({ id: tag >>> 3, value: data.subarray(at, at + length) });
    at += length;
  }
  return found;
}

/** Mã tiện ích là 16 byte đầu của SHA-256 khóa công khai, viết bằng chữ a đến p. */
export function idFromKey(key: Buffer): string {
  return createHash('sha256').update(key).digest('hex').slice(0, 32).replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
}

/** Kiểm tra mọi chữ ký của gói CRX3 rồi trả về phần zip và khóa của chính tiện ích. */
export function readCrx(crx: Buffer): { files: Files; key: string; id: string } {
  if (crx.length < 12 || crx.toString('latin1', 0, 4) !== 'Cr24') throw new Error(BROKEN);
  if (crx.readUInt32LE(4) !== 3) throw new Error('Gói .crx này theo định dạng cũ, Chrome cũng không còn nhận.');
  const headerEnd = 12 + crx.readUInt32LE(8);
  if (headerEnd > crx.length) throw new Error(BROKEN);
  const header = fields(crx.subarray(12, headerEnd));
  const zip = crx.subarray(headerEnd);
  const signed = header.find((f) => f.id === 10_000)?.value;
  const crxId = signed && fields(signed).find((f) => f.id === 1)?.value;
  if (!signed || !crxId) throw new Error(BROKEN);
  const length = Buffer.alloc(4);
  length.writeUInt32LE(signed.length);
  const payload = Buffer.concat([Buffer.from('CRX3 SignedData\0', 'latin1'), length, signed, zip]);
  let own: Buffer | null = null;
  for (const proof of header.filter((f) => f.id === 2 || f.id === 3)) {
    const parts = fields(proof.value);
    const key = parts.find((f) => f.id === 1)?.value;
    const signature = parts.find((f) => f.id === 2)?.value;
    let valid = false;
    try {
      valid = !!key && !!signature && verify('sha256', payload, createPublicKey({ key, format: 'der', type: 'spki' }), signature);
    } catch {
      valid = false;
    }
    if (!valid || !key) throw new Error('Chữ ký của tiện ích không đúng. File có thể đã bị sửa.');
    if (createHash('sha256').update(key).digest().subarray(0, 16).equals(crxId)) own = key;
  }
  if (!own) throw new Error('Chữ ký của tiện ích không đúng. File có thể đã bị sửa.');
  return { files: readZip(zip), key: own.toString('base64'), id: idFromKey(own) };
}
