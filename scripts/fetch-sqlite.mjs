/** Tải better-sqlite3 biên dịch sẵn cho bản Mac cũ, kiểm tra mã SHA-256 rồi đặt vào vendor/sqlite. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const VERSION = '12.10.0';
const SHA256 = {
  'electron-v128-darwin-x64': '8deb3b918e3dcac60969e1fb25a9be59fedc82d2301199e52248d9fe36c4ffa7',
  'electron-v128-darwin-arm64': '34b637eb9a05f9e4fd315890d728282a887b1df7f38fb6ef780a50b74cb34f08',
  'electron-v128-linux-x64': '51fd839bcc9492b01855c354c67d00c23001c3c6b595c023ffa244402c5d3a33',
  'node-v127-linux-x64': '899dcec7d0e4e2ec35db783a9155b878ae15754512585de7352bbd33cb1d6c48'
};

const wanted = process.argv.slice(2);
for (const target of wanted.length ? wanted : ['electron-v128-darwin-x64', 'electron-v128-darwin-arm64']) {
  const folder = join('vendor/sqlite', target);
  if (existsSync(join(folder, 'better_sqlite3.node'))) continue;
  const url = `https://github.com/WiseLibs/better-sqlite3/releases/download/v${VERSION}/better-sqlite3-v${VERSION}-${target}.tar.gz`;
  const archive = join(folder, 'download.tar.gz');
  mkdirSync(folder, { recursive: true });
  execFileSync('curl', ['-sSfL', '-o', archive, url], { stdio: 'inherit' });
  const bytes = readFileSync(archive);
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (hash !== SHA256[target]) {
    rmSync(archive);
    throw new Error(`Mã SHA-256 của ${target} không khớp: ${hash}`);
  }
  execFileSync('tar', ['-xzf', archive, '-C', folder, '--strip-components=2', 'build/Release/better_sqlite3.node']);
  rmSync(archive);
  console.log('Đã tải', target);
}
