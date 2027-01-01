import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';

/** Phải biết trước khi Electron sẵn sàng, lúc chưa mở được kho dữ liệu, nên dùng một file đánh dấu riêng. */
const marker = (): string => join(app.getPath('userData'), 'tat-tang-toc-do-hoa');

export const accelerationWanted = (): boolean => !existsSync(marker());

export function setAcceleration(on: boolean): void {
  if (on) rmSync(marker(), { force: true });
  else writeFileSync(marker(), '');
}
