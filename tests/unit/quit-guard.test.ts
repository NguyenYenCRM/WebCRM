import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { describe, expect, it } from 'vitest';
import { endIfStuck } from '../../electron/main/quit-guard';

describe.skipIf(process.platform === 'win32')('canh lúc thoát', () => {
  it('buộc dừng tiến trình không tự thoát, sau đúng thời gian chờ', async () => {
    const stuck = spawn('/bin/sh', ['-c', `trap '' TERM; echo; while :; do sleep 0.1; done`]);
    await once(stuck.stdout, 'data');
    const from = Date.now();
    endIfStuck(stuck.pid, 1);
    const [, signal] = await once(stuck, 'exit') as [number | null, string | null];
    expect(signal).toBe('SIGKILL');
    expect(Date.now() - from).toBeGreaterThan(900);
  });

  it('không đụng tới tiến trình tự thoát kịp', async () => {
    const quick = spawn('/bin/sh', ['-c', 'sleep 0.3']);
    endIfStuck(quick.pid, 2);
    const [code] = await once(quick, 'exit') as [number | null];
    expect(code).toBe(0);
  });
});
