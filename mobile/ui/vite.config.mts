import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const { author, version, updateRepository, syncServer } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { author: string; version: string; updateRepository: string; syncServer: { url: string; key: string } };

/** Giao diện nằm trong ứng dụng và được nạp như file tĩnh, nên dùng script thường (defer) thay cho module. */
const classicScript: Plugin = {
  name: 'webcrm-classic-script',
  enforce: 'post',
  transformIndexHtml: { order: 'post', handler: (html) => html.replace(/<script type="module"( crossorigin)?/g, '<script defer').replace(/<link rel="stylesheet" crossorigin/g, '<link rel="stylesheet"') }
};

/** Danh sách chặn nằm cạnh giao diện, nên có sẵn trong cả bản Android lẫn iPhone. */
const blocklist: Plugin = {
  name: 'webcrm-blocklist',
  generateBundle() { this.emitFile({ type: 'asset', fileName: 'blocklist.bin', source: readFileSync(new URL('../../resources/blocklist.bin', import.meta.url)) }); }
};

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  define: {

    __SYNC_SERVER__: JSON.stringify(syncServer),
    __AUTHOR__: JSON.stringify(author), __VERSION__: JSON.stringify(version), __REPOSITORY__: JSON.stringify(updateRepository) },
  plugins: [react(), classicScript, blocklist],
  build: {
    outDir: 'dist', emptyOutDir: true, target: ['safari15', 'chrome87'], modulePreload: false, assetsInlineLimit: 0,
    rollupOptions: { output: { format: 'iife', entryFileNames: 'app.js', assetFileNames: '[name][extname]' } }
  }
});
