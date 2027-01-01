import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, defineConfig, type Plugin } from 'vite';
import { parseFilters } from '../../electron/main/adblock/filters';
import { webkitRules } from './ad-rules';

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

const TARGET = ['safari15', 'chrome87'];
/** Gói một file thành một script thường. */
async function bundle(file: string): Promise<string> {
  const result = await build({
    configFile: false, logLevel: 'error',
    build: { write: false, target: TARGET, lib: { entry: fileURLToPath(new URL(file, import.meta.url)), formats: ['iife'], name: 'webcrmBundle' } }
  });
  const output = (Array.isArray(result) ? result[0]! : result) as { output: { code?: string }[] };
  return output.output[0]!.code!;
}

/** Mã chạy trong mỗi trang web, nằm trong giao diện dưới dạng chữ. Bọc thêm một lớp để không để lại biến nào cho trang. */
const agent: Plugin = {
  name: 'webcrm-agent',
  resolveId: (id) => (id === 'virtual:agent' ? '\0virtual:agent' : null),
  async load(id) { return id === '\0virtual:agent' ? `export default ${JSON.stringify(`(() => {${await bundle('agent/agent.ts')}})();`)}` : null; }
};

/** Bộ dịch: worker nối liền với file đi kèm của Bergamot, cùng phần WebAssembly. */
const translator: Plugin = {
  name: 'webcrm-translator',
  async generateBundle() {
    const folder = new URL('../../node_modules/@browsermt/bergamot-translator/worker/', import.meta.url);
    const glue = readFileSync(new URL('bergamot-translator-worker.js', folder), 'utf8');
    this.emitFile({ type: 'asset', fileName: 'bo-dich.js', source: `${await bundle('agent/translate-worker.ts')}\n${glue}` });
    this.emitFile({ type: 'asset', fileName: 'bo-dich.wasm', source: readFileSync(new URL('bergamot-translator-worker.wasm', folder)) });
  }
};

/** Bộ lọc quảng cáo, tách theo nơi dùng: giao diện ẩn phần tử, Android và iPhone chặn mạng theo cách riêng. */
const adblock: Plugin = {
  name: 'webcrm-adblock',
  generateBundle() {
    const { version, block, allow, generic, specific, unhide, noGeneric, noHiding } = parseFilters(readFileSync(new URL('../../resources/adblock.json.gz', import.meta.url)));
    const emit = (fileName: string, source: string): void => void this.emitFile({ type: 'asset', fileName, source });
    emit('an-quang-cao.js', `window.webcrmHide=${JSON.stringify({ generic, specific, unhide, noGeneric, noHiding })}`);
    emit('quang-cao-android.json', JSON.stringify({ block, allow }));
    emit('quang-cao-ios.json', JSON.stringify([...webkitRules(block, 'block'), ...webkitRules(allow, 'ignore-previous-rules')]));
    emit('quang-cao-ban.txt', version);
  }
};

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  define: {
    __SYNC_SERVER__: JSON.stringify(syncServer),
    __AUTHOR__: JSON.stringify(author), __VERSION__: JSON.stringify(version), __REPOSITORY__: JSON.stringify(updateRepository)
  },
  plugins: [react(), classicScript, blocklist, agent, translator, adblock],
  build: {
    outDir: 'dist', emptyOutDir: true, target: TARGET, modulePreload: false, assetsInlineLimit: 0,
    rollupOptions: { output: { format: 'iife', entryFileNames: 'app.js', assetFileNames: '[name][extname]' } }
  }
});
