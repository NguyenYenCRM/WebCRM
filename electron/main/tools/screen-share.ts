import { desktopCapturer, shell, systemPreferences, type Session, type WebContents } from 'electron';
import type { PageRequests } from './page-requests';

export interface ScreenShareEvents {
  requests: PageRequests;
  /** Tab chứa khung đã xin; null khi không phải tab của WebCRM. */
  contentsOf(frame: Electron.WebFrameMain | null): WebContents | null;
  notify(contents: WebContents, message: string): void;
  /** Trang vừa được xem màn hình. */
  onShared(contents: WebContents): void;
}

const MAC_SCREEN_SETTINGS = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture';

/** Website chỉ nhận đúng màn hình hoặc cửa sổ mà người dùng chọn trong hộp thoại, và phải hỏi lại mỗi lần. */
export function allowScreenShare(session: Session, events: ScreenShareEvents): void {
  session.setDisplayMediaRequestHandler((request, callback) => {
    const refuse = (): void => {
      // Electron báo lỗi cho website rồi ném lại lỗi đó ở đây.
      try { callback(null as never); } catch { /* đã từ chối */ }
    };
    void choose(request, events).then((chosen) => chosen ? callback(chosen) : refuse(), (error) => {
      console.error('[webcrm] Không chia sẻ được màn hình:', error);
      refuse();
    });
  });
}

async function choose(request: Electron.DisplayMediaRequestHandlerHandlerRequest, events: ScreenShareEvents): Promise<Electron.Streams | null> {
  const contents = events.contentsOf(request.frame);
  if (!contents || !request.videoRequested || !URL.canParse(contents.getURL())) return null;
  // Hỏi riêng từng loại: trên Linux, không liệt kê được cửa sổ thì hỏi chung sẽ mất cả màn hình.
  const list = (type: 'screen' | 'window') => desktopCapturer.getSources({ types: [type], thumbnailSize: { width: 320, height: 200 } }).catch(() => []);
  const sources = [...await list('screen'), ...await list('window')];
  if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
    events.notify(contents, 'Hãy cho phép WebCRM ghi màn hình trong Cài đặt hệ thống của Mac, rồi mở lại WebCRM.');
    void shell.openExternal(MAC_SCREEN_SETTINGS);
    return null;
  }
  if (sources.length === 0) {
    events.notify(contents, 'Hệ điều hành không cho WebCRM xem màn hình nào để chia sẻ.');
    return null;
  }
  const answer = await events.requests.ask(contents, {
    kind: 'screen',
    host: new URL(contents.getURL()).host,
    // Chỉ Windows cho lấy tiếng của máy.
    canShareAudio: request.audioRequested && process.platform === 'win32',
    sources: sources.map((s) => ({ id: s.id, name: s.name, kind: s.id.startsWith('screen:') ? 'screen' as const : 'window' as const, thumbnail: s.thumbnail.isEmpty() ? '' : s.thumbnail.toDataURL() }))
  });
  if (!answer || !('source' in answer)) return null;
  const video = sources.find((s) => s.id === answer.source);
  if (!video) return null;
  events.onShared(contents);
  return { video, ...(answer.audio && request.audioRequested && process.platform === 'win32' ? { audio: 'loopback' as const } : {}) };
}
