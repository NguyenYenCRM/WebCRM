/**
 * Thử chương trình hỏi mật khẩu đăng nhập máy (native/mo-khoa) với hộp thoại thật của Mac và Windows: gõ sai, gõ đúng, bấm Hủy.
 *   node tests/e2e/mo-khoa.mjs <file chạy>
 * Trên Windows, bài này đặt lại mật khẩu của tài khoản đang dùng, nên chỉ chạy trên máy thử của GitHub.
 * Mac không cho đặt lại khi chưa biết mật khẩu cũ, nên ở đó chưa thử được lượt gõ đúng.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { userInfo } from 'node:os';
import { resolve } from 'node:path';

if (process.env.GITHUB_ACTIONS !== 'true') throw new Error('Chỉ chạy trên máy thử của GitHub, vì bài này đổi mật khẩu đăng nhập máy.');
const mac = process.platform === 'darwin';
const helper = resolve(process.argv[2]);
const RIGHT = 'Thu-Mo-Khoa-2468';
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const powershell = (script) => execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' });
mkdirSync('anh-chup', { recursive: true });

if (!mac) {
  execFileSync('net', ['user', userInfo().username, RIGHT], { stdio: 'inherit' });
  console.log(execFileSync(helper, ['--thu'], { encoding: 'utf8' }));
}

const ENTER = '{ENTER}', ESC = '{ESC}';
function type(...keys) {
  if (mac) {
    const lines = keys.map((k) => (k === ENTER ? 'key code 36' : k === ESC ? 'key code 53' : `keystroke "${k}"`));
    execFileSync('osascript', ['-e', `tell application "System Events"\n${lines.join('\ndelay 0.5\n')}\nend tell`], { stdio: 'inherit' });
  } else powershell(`Add-Type -AssemblyName System.Windows.Forms; ${keys.map((k) => `[System.Windows.Forms.SendKeys]::SendWait('${k}'); Start-Sleep -Milliseconds 400`).join('; ')}`);
}
function shoot(name) {
  const file = resolve('anh-chup', `${name}.png`);
  if (mac) {
    execFileSync('screencapture', ['-x', file]);
    console.log(execFileSync('swift', ['tests/e2e/doc-chu.swift', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).replaceAll('\n', ' | '));
  } else powershell(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save('${file}')`);
}

let failed = 0;
/** `steps`: mỗi lượt gõ vào hộp thoại. */
async function check(name, steps, wanted) {
  const child = spawn(helper, mac ? ['hiện mật khẩu đã lưu'] : ['Nhập mật khẩu đăng nhập Windows để xem mật khẩu đã lưu.', '0'], { stdio: ['ignore', 'inherit', 'inherit'] });
  const gone = new Promise((done) => child.once('exit', done));
  let code = await Promise.race([gone, sleep(4000).then(() => 'đang hỏi')]);
  if (code === 'đang hỏi') shoot(`hoi-mat-khau-${name}`.replaceAll(' ', '-'));
  for (const keys of steps) {
    if (code !== 'đang hỏi') break;
    type(...keys);
    code = await Promise.race([gone, sleep(4000).then(() => 'đang hỏi')]);
  }
  child.kill();
  const ok = code === wanted;
  failed += ok ? 0 : 1;
  console.log(`${ok ? '✓' : '✗'} ${name}: ${code}${ok ? '' : `, phải là ${wanted}`}`);
  await gone;
}
await check('bam huy', [[ESC]], 1);
await check('go sai', [['sai-roi', ENTER]], 'đang hỏi');
if (!mac) await check('go dung', [[RIGHT, ENTER]], 0);
if (!mac) {
  // Windows Server đòi mật khẩu phức tạp, phải tắt thì mới đặt được mật khẩu trống như nhiều máy ở nhà.
  powershell(`cd $env:RUNNER_TEMP; net accounts /minpwlen:0; secedit /export /cfg p.cfg; (Get-Content p.cfg) -replace 'PasswordComplexity = 1','PasswordComplexity = 0' | Set-Content p.cfg; secedit /configure /db p.sdb /cfg p.cfg /areas SECURITYPOLICY`);
  execFileSync(`net user ${userInfo().username} ""`, { shell: true, stdio: 'inherit' });
  await check('may khong co mat khau', [[ENTER]], 2);
}
assert.equal(failed, 0);
