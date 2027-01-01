/* Ẩn phần tử quảng cáo riêng của từng trang. Chạy lúc trang mới bắt đầu, tách khỏi mã của trang. */
(() => {
  const { specific, unhide } = JSON.parse(__WEBCRM_DATA__);
  const labels = location.hostname.split('.');
  const names = [];
  for (let i = 0; i < labels.length; i++) {
    names.push(labels.slice(i).join('.'));
    for (let end = Math.max(i + 1, labels.length - 2); end < labels.length; end++) names.push(`${labels.slice(i, end).join('.')}.*`);
  }
  const pick = (groups) => names.flatMap((n) => (Object.hasOwn(groups, n) ? groups[n] : []));
  const shown = new Set(pick(unhide));
  const css = [
    ...pick(specific).filter((s) => !shown.has(s)).map((s) => `${s}{display:none!important}`),
    ...[...shown].map((s) => `${s}{display:revert!important}`)
  ].join('\n');
  if (!css) return;
  const style = document.createElement('style');
  style.textContent = css;
  const add = () => {
    const root = document.head ?? document.documentElement;
    if (root) root.append(style);
    return root !== null;
  };
  if (!add()) {
    const wait = new MutationObserver(() => add() && wait.disconnect());
    wait.observe(document, { childList: true });
  }
})();
