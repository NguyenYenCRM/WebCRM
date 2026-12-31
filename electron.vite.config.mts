import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import { resolve } from 'node:path';

/** WEBCRM_LEGACY=1: bản cho máy Mac cũ (macOS 10.15 đến 12), chạy trên Electron 32 (Node 20, Chrome 128). */
const legacy = process.env['WEBCRM_LEGACY'] === '1';
const outDir = (part: string): string => `${legacy ? 'out-legacy' : 'out'}/${part}`;
const nodeTarget = legacy ? { target: 'node20.18' } : {};
const alias: Record<string, string> = legacy ? { 'node:sqlite': resolve('electron/legacy/sqlite.ts') } : {};

export default defineConfig({
  main: {
    resolve: { alias },
    build: { outDir: outDir('main'), ...nodeTarget, externalizeDeps: { exclude: ['tldts'] }, rollupOptions: { input: { main: resolve('electron/main/main.ts') } } }
  },
  preload: {
    // Preload trong sandbox bắt buộc là một file CommonJS duy nhất.
    build: { outDir: outDir('preload'), ...nodeTarget, rollupOptions: { input: { index: resolve('electron/preload/index.ts') }, output: { format: 'cjs', entryFileNames: '[name].js' } } }
  },
  renderer: {
    root: '.',
    build: { outDir: outDir('renderer'), ...(legacy ? { target: 'chrome128' } : {}), minify: true, rollupOptions: { input: { index: resolve('index.html') } } },
    server: { host: '127.0.0.1', hmr: { protocol: 'ws', host: '127.0.0.1' } },
    plugins: [react(), tailwindcss()]
  }
});
