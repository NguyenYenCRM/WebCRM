import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

/** WEBCRM_LEGACY=1: bản cho máy Mac cũ (macOS 10.15 đến 12), chạy trên Electron 32 (Node 20, Chrome 128). */
const legacy = process.env['WEBCRM_LEGACY'] === '1';
const outDir = (part: string): string => `${legacy ? 'out-legacy' : 'out'}/${part}`;
const nodeTarget = legacy ? { target: 'node20.18' } : {};
const alias: Record<string, string> = legacy ? { './sqlite': resolve('electron/legacy/sqlite.ts') } : {};

/**
 * Sửa thư viện electron-chrome-extensions 4.10.0 lúc build:
 * - Chrome mới có thêm biến `browser`; không trỏ nó về bản đã bổ sung thì uBlock Origin và KeePassXC không chạy.
 * - Bỏ các dòng ghi nhật ký mọi lệnh ra bảng điều khiển.
 */
const patchExtensionPreload: Plugin = {
  name: 'webcrm-extension-preload',
  transform(code, id) {
    if (!id.replaceAll('\\', '/').endsWith('electron-chrome-extensions/dist/chrome-extension-api.preload.js')) return null;
    const freeze = 'Object.freeze(chrome);';
    if (code.split(freeze).length !== 2) throw new Error('electron-chrome-extensions đã đổi, phải xem lại bản sửa.');
    const alias = 'if (globalThis.browser) Object.defineProperty(globalThis, "browser", { value: chrome, configurable: true, enumerable: true, writable: true });';
    // Electron có sẵn onHeadersReceived, còn bản thay thế của thư viện không bao giờ báo sự kiện.
    const received = 'onHeadersReceived: new ExtensionEvent("webRequest.onHeadersReceived")';
    if (!code.includes(received)) throw new Error('electron-chrome-extensions đã đổi, phải xem lại bản sửa.');
    return {
      code: code.replace(freeze, `${freeze} ${alias}`).replace(received, `onHeadersReceived: base?.onHeadersReceived ?? ${received.split(': ')[1]}`).replaceAll('if (true) {', 'if (false) {'),
      map: null
    };
  }
};

export default defineConfig({
  main: {
    resolve: { alias },
    build: { outDir: outDir('main'), ...nodeTarget, externalizeDeps: { exclude: ['tldts', 'electron-chrome-extensions', 'debug', 'ms', '@anthropic-ai/sdk', 'eld'] }, rollupOptions: { input: { main: resolve('electron/main/main.ts'), 'translate-engine': resolve('electron/translate/engine.ts') } } }
  },
  preload: {
    plugins: [patchExtensionPreload],
    // Preload trong sandbox bắt buộc là một file CommonJS duy nhất, nên các file này không được dùng chung mã.
    build: { outDir: outDir('preload'), ...nodeTarget, externalizeDeps: { exclude: ['electron-chrome-extensions'] }, rollupOptions: { input: { index: resolve('electron/preload/index.ts'), extension: resolve('electron/preload/extension.ts'), page: resolve('electron/preload/page.ts') }, output: { format: 'cjs', entryFileNames: '[name].js' } } }
  },
  renderer: {
    root: '.',
    build: { outDir: outDir('renderer'), ...(legacy ? { target: 'chrome128' } : {}), minify: true, rollupOptions: { input: { index: resolve('index.html') } } },
    server: { host: '127.0.0.1', hmr: { protocol: 'ws', host: '127.0.0.1' } },
    plugins: [react(), tailwindcss()]
  }
});
