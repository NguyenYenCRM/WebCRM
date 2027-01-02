/** Nạp vào tiến trình chính trước mã của WebCRM: kéo dài và dồn dập quãng "đã thoát nhưng chưa dừng hẳn", vốn chỉ thỉnh thoảng mới đủ dài để lộ lỗi. */
const { app, dialog } = require('electron');
const log = (text) => process.stdout.write(`@@${text}\n`);
const realInterval = globalThis.setInterval;
const repeating = new Map();
globalThis.setInterval = (work, ms, ...rest) => {
  const timer = realInterval(work, ms, ...rest);
  if (ms >= 1000) repeating.set(timer, () => work(...rest));
  return timer;
};
const realClear = globalThis.clearInterval;
globalThis.clearInterval = (timer) => { repeating.delete(timer); realClear(timer); };
dialog.showErrorBox = (title, content) => log(`HOP-LOI ${content.split('\n').slice(0, 2).join(' ')}`);

const attempt = (name, work) => {
  try { work(); } catch (error) { log(`LOI ${name}: ${error.message}`); }
};
app.on('quit', () => {
  log('THOAT');
  for (const work of repeating.values()) attempt('việc lặp lại', work);
  attempt('mở lại', () => app.emit('second-instance', {}, ['webcrm', 'https://example.com/'], ''));
  attempt('bấm biểu tượng', () => app.emit('activate', {}, false));
  attempt('cửa sổ', () => app.emit('browser-window-focus', {}, null));
  attempt('liên kết', () => app.emit('open-url', { preventDefault() {} }, 'https://example.com/'));
  // Một lỗi bất kỳ lúc này không được hiện thành hộp báo lỗi.
  process.emit('uncaughtException', new Error('lỗi cố ý'), 'uncaughtException');
  const end = Date.now() + 200;
  while (Date.now() < end);
  log('XONG');
});
