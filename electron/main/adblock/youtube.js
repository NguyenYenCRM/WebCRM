/*
 * Quảng cáo trong video YouTube đến cùng máy chủ với video nên không chặn bằng địa chỉ được. Phần này bỏ danh sách quảng cáo
 * khỏi dữ liệu trước khi trình phát đọc; quảng cáo nào vẫn lọt thì được tua tới cuối.
 */
(() => {
  const ADS = ['adPlacements', 'adSlots', 'playerAds', 'adBreakHeartbeatParams'];
  const clean = (data) => {
    if (typeof data !== 'object' || data === null) return data;
    for (const item of Array.isArray(data) ? data : [data]) {
      for (const part of [item, item?.playerResponse]) {
        if (typeof part !== 'object' || part === null) continue;
        for (const key of ADS) if (key in part) delete part[key];
      }
    }
    return data;
  };

  let first;
  try {
    Object.defineProperty(window, 'ytInitialPlayerResponse', { configurable: true, get: () => first, set: (value) => { first = clean(value); } });
  } catch {
    // Trang đã tự đặt biến này: còn cách tua ở dưới.
  }
  const wrap = (owner, name, change) => {
    owner[name] = new Proxy(owner[name], { apply: (target, self, args) => change(Reflect.apply(target, self, args)) });
  };
  wrap(JSON, 'parse', clean);
  wrap(Response.prototype, 'json', (result) => result.then(clean));

  setInterval(() => {
    const player = document.querySelector('.html5-video-player.ad-showing');
    if (!player) return;
    const video = player.querySelector('video');
    if (video && Number.isFinite(video.duration) && video.currentTime < video.duration - 0.2) video.currentTime = video.duration;
    player.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button')?.click();
  }, 300);
})();
