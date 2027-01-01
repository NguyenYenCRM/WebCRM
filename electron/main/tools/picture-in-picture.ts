import type { WebContents } from 'electron';

/** Chọn video lớn nhất đang hiện. Bấm lần nữa thì đưa video về trang. */
const SCRIPT = `(async () => {
  if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return true; }
  const area = (v) => { const r = v.getBoundingClientRect(); return r.width * r.height; };
  const [video] = [...document.querySelectorAll('video')].filter((v) => v.readyState > 0 && area(v) > 0)
    .sort((a, b) => Number(b.paused === false) - Number(a.paused === false) || area(b) - area(a));
  if (!video) return false;
  video.disablePictureInPicture = false;
  await video.requestPictureInPicture();
  return true;
})()`;

export async function togglePictureInPicture(contents: WebContents): Promise<boolean> {
  for (const frame of contents.mainFrame.framesInSubtree) {
    if (await frame.executeJavaScript(SCRIPT, true).catch(() => false)) return true;
  }
  return false;
}
