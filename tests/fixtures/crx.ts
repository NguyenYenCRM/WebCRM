/** Tạo gói .zip và .crx đã ký để kiểm thử, không cần công cụ ngoài. */
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { crc32, deflateRawSync } from 'node:zlib';

export function makeZip(files: Record<string, string | Buffer>): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const packed = deflateRawSync(data);
    const path = Buffer.from(name);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x800, 2);
    common.writeUInt16LE(8, 4);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(path.length, 22);
    const entry = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), common, path, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\0', 'latin1'), common, tail, path]));
    local.push(entry);
    offset += entry.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(central.length, 4);
  end.writeUInt16LE(central.length, 6);
  end.writeUInt32LE(directory.length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...local, directory, Buffer.from('PK\x05\x06', 'latin1'), end]);
}

function varint(value: number): Buffer {
  const bytes: number[] = [];
  for (; value > 0x7f; value = Math.floor(value / 128)) bytes.push((value & 0x7f) | 0x80);
  return Buffer.from([...bytes, value]);
}
const field = (id: number, value: Buffer): Buffer => Buffer.concat([varint(id * 8 + 2), varint(value.length), value]);

export interface Signer { publicKey: Buffer; privateKey: KeyObject; id: string }
export function makeSigner(): Signer {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const der = publicKey.export({ type: 'spki', format: 'der' });
  const hex = createHash('sha256').update(der).digest('hex').slice(0, 32);
  return { publicKey: der, privateKey, id: [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('') };
}

export function makeCrx(files: Record<string, string | Buffer>, signer: Signer): Buffer {
  const zip = makeZip(files);
  const signed = field(1, createHash('sha256').update(signer.publicKey).digest().subarray(0, 16));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(signed.length);
  const signature = sign('sha256', Buffer.concat([Buffer.from('CRX3 SignedData\0'), size, signed, zip]), signer.privateKey);
  const header = Buffer.concat([field(2, Buffer.concat([field(1, signer.publicKey), field(2, signature)])), field(10_000, signed)]);
  const start = Buffer.from('Cr24\x03\0\0\0\0\0\0\0', 'latin1');
  start.writeUInt32LE(header.length, 8);
  return Buffer.concat([start, header, zip]);
}
