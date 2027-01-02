/** Sau khi dữ liệu đã đóng, WebCRM còn sống thêm một lát: không việc nào được đọc dữ liệu nữa và không được hiện hộp báo lỗi. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const PORT = 9361;
const electron = createRequire(import.meta.url)('electron') as unknown as string;
const child = spawn(electron, [
  '-r', resolve('tests/support/quit-probe.cjs'), '.', `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'webcrm-thoat-'))}`, '--no-proxy-server',
  ...(process.platform === 'linux' ? ['--no-sandbox'] : [])
], { stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text: string) => { output += text; });
const ended = once(child, 'exit');
const timeout = setTimeout(() => child.kill('SIGKILL'), 90_000);

interface Target { url: string; title: string }
const ask = async <T,>(path: string): Promise<T> => (await fetch(`http://127.0.0.1:${PORT}/json/${path}`)).json() as Promise<T>;
for (;;) {
  assert.equal(child.exitCode ?? child.signalCode, null, output);
  const pages = await ask<Target[]>('list').catch(() => []);
  if (pages.some((p) => p.url.startsWith('webcrm://ui'))) break;
  await new Promise((done) => setTimeout(done, 200));
}
await new Promise((done) => setTimeout(done, 3000));
const control = new WebSocket((await ask<{ webSocketDebuggerUrl: string }>('version')).webSocketDebuggerUrl);
await once(control, 'open');
control.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
await ended;
clearTimeout(timeout);

const seen = output.split(/\r?\n/).filter((line) => line.startsWith('@@'));
assert.deepEqual(seen, ['@@THOAT', '@@XONG'], output);
assert.match(output, /Lỗi sau khi đã đóng dữ liệu/);
console.log('✓ Thoát: không việc nào đọc dữ liệu đã đóng, không hiện hộp báo lỗi');
