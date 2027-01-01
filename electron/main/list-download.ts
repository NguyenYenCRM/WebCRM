import { session } from 'electron';

const TIMEOUT_MS = 60_000;
const MAX_BYTES = 20_000_000;

/** Tải một file từ nhánh `danh-sach-chan` của kho, qua session riêng không cookie. */
export async function downloadList(repository: string, name: string): Promise<Buffer> {
  const url = `https://raw.githubusercontent.com/${repository}/danh-sach-chan/${name}`;
  const response = await session.fromPartition('webcrm-safety').fetch(url, { credentials: 'omit', cache: 'no-cache', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(String(response.status));
  const file = Buffer.from(await response.arrayBuffer());
  if (file.length > MAX_BYTES) throw new Error('Danh sách quá lớn');
  return file;
}
