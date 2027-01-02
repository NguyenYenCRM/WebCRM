/**
 * Cầu nối với phần chạy trên máy (Kotlin trên Android, Swift trên iPhone và iPad).
 * Chỉ giao diện này gọi được cầu nối; website nằm trong khung riêng và không thấy nó.
 */
import { watchTouches, whenCalm } from './calm';

export interface Insets { top: number; bottom: number; left: number; right: number; keyboard: boolean }
export interface PageError { code: string; message: string }
export type DownloadStatus = 'running' | 'done' | 'failed';
export interface DownloadItem { id: string; name: string; status: DownloadStatus; received: number; total: number; time: number }

export interface Ready {
  platform: 'android' | 'ios';
  /** Tab riêng tư cần kho cookie riêng; máy có Android System WebView quá cũ thì không có. */
  privateTabs: boolean;
  insets: Insets;
  /** Android báo chế độ tối của máy ở đây; iOS để null vì giao diện tự nhận ra. */
  systemDark: boolean | null;
  state: string | null;
  history: string | null;
  library: string | null;
  /** Địa chỉ mà ứng dụng khác nhờ mở. */
  launchUrl: string | null;
}

interface Methods {
  ready: [Record<string, never>, Ready];
  save: [{ name: 'state' | 'history' | 'library'; text: string }, null];
  layout: [{ x: number; y: number; width: number; height: number }, null];
  tabOpen: [{ id: string; url: string; private: boolean; desktop: boolean; zoom: number }, null];
  tabLoad: [{ id: string; url: string }, null];
  tabShow: [{ id: string | null }, null];
  tabClose: [{ id: string }, null];
  tabBack: [{ id: string }, null];
  tabForward: [{ id: string }, null];
  /** Mở trang nguy hiểm dù đã được cảnh báo. */
  tabAccept: [{ id: string }, null];
  /** Loại trang cần chặn, các trang luôn được mở, và nơi lấy danh sách chặn mới. */
  safety: [{ danger: boolean; adult: boolean; gambling: boolean; allowed: string[]; source: string }, null];
  tabReload: [{ id: string }, null];
  tabStop: [{ id: string }, null];
  tabDesktop: [{ id: string; on: boolean }, null];
  zoom: [{ value: number }, null];
  find: [{ id: string; text: string }, null];
  findNext: [{ id: string; forward: boolean }, null];
  findStop: [{ id: string }, null];
  print: [{ id: string }, null];
  fetchText: [{ url: string; limit: number }, { ok: boolean; status: number; text: string }];
  /**
   * Gọi máy chủ đồng bộ hoặc dịch vụ AI, chỉ https, không có cookie. `stream`: các dòng của câu trả lời tới dần qua sự kiện `lines`,
   * và `text` chỉ có chữ khi máy chủ báo lỗi. Không có mạng thì lời gọi bị từ chối.
   */
  request: [{ id: string; method: string; url: string; headers: Record<string, string>; body: string | null; stream: boolean }, { status: number; text: string }];
  requestCancel: [{ id: string }, null];
  /** Nơi cất phiên đăng nhập, khóa AI và mật khẩu, được hệ điều hành mã hóa. `text` null là xóa. */
  secretRead: [{ name: SecretName }, string | null];
  secretWrite: [{ name: SecretName; text: string | null }, null];
  share: [{ url: string; title: string }, null];
  /** `secret`: mật khẩu; iPhone tự xóa khỏi bộ nhớ tạm sau một phút, Android không hiện nó ra màn hình. */
  copy: [{ text: string; secret?: boolean }, null];
  exportFile: [{ name: string; text: string }, null];
  clearData: [{ cookies: boolean; cache: boolean }, null];
  theme: [{ mode: 'auto' | 'light' | 'dark'; dark: boolean }, null];
  downloadOpen: [{ id: string }, null];
  /** Hỏi lại các file đang tải dở từ lần chạy trước; câu trả lời là sự kiện `download`. */
  downloadCheck: [{ ids: string[] }, null];
  downloadCancel: [{ id: string }, null];
  /** Android: tải bản WebCRM mới và so mã. */
  updateFetch: [{ url: string; size: number; sha256: string }, boolean];
  /** Android: cài bản đã tải. `asked`: người dùng vừa bấm nút, nên được hiện câu hỏi của Android; không thì hẹn cài sau khi người dùng đã rời đi một lúc, và chỉ khi Android không hỏi gì. */
  updateInstall: [{ sha256: string; asked: boolean }, null];
  minimize: [Record<string, never>, null];
  /** Mã chạy lúc bắt đầu mỗi trang: `agent` ở chỗ trang không thấy (Android: tự giấu mình), `page` ngay trong trang. */
  pageScripts: [{ agent: string; page: string }, null];
  /** Gửi cho mã `agent` của trang chính. Trang đã đổi (khác `doc`) thì bỏ qua. */
  pagePost: [{ id: string; doc: string; text: string }, null];
  /** Chặn quảng cáo ở mạng, trừ các website trong `allowed`. */
  ads: [{ on: boolean; allowed: string[] }, null];
  /** Android: để dịch vụ tự điền của máy (như Google) làm việc trong các trang. iPhone luôn có ở trên bàn phím. */
  autofill: [{ device: boolean }, null];
  /** Hỏi vân tay, khuôn mặt hoặc mã khóa máy. Máy không đặt khóa thì trả về true. */
  authenticate: [{ reason: string }, boolean];
  /** Các địa chỉ số của một tên miền, theo DNS của mạng. */
  lookup: [{ host: string }, string[]];
  /** Cho các trang dùng DNS qua HTTPS. false: máy này không làm được. */
  dns: [{ on: boolean }, boolean];
  /** Các file bộ ngôn ngữ, giao diện đọc được ở /models/<tên>. Tiến độ tải là sự kiện `received`. */
  fileFetch: [{ id: string; url: string; name: string; limit: number }, null];
  fileList: [Record<string, never>, Record<string, number>];
  fileDelete: [{ name: string }, null];
}
export type SecretName = 'sync' | 'ai' | 'passwords';
export type Method = keyof Methods;

export type NativeEvent =
  | { type: 'tab'; id: string; url: string; title: string; loading: boolean; progress: number; back: boolean; forward: boolean; error: PageError | null }
  | { type: 'opened'; id: string; opener: string; private: boolean; url: string; background: boolean }
  | { type: 'link'; url: string; opener: string }
  | { type: 'dark'; on: boolean }
  | { type: 'closed'; id: string }
  | { type: 'crashed'; id: string }
  | { type: 'download'; id: string; name: string; status: DownloadStatus; received: number; total: number }
  | { type: 'found'; id: string; index: number; count: number }
  | { type: 'insets'; insets: Insets }
  | { type: 'open'; url: string }
  | { type: 'lines'; id: string; text: string }
  | { type: 'received'; id: string; received: number; total: number }
  /** Tin của mã `agent`; `origin` và `url` do phần native lấy từ khung gửi tin. */
  | { type: 'page'; id: string; doc: string; origin: string; url: string; text: string }
  | { type: 'toast'; text: string }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'back' };

interface AndroidPort { postMessage(text: string): void; onmessage: ((event: { data: string }) => void) | null }
interface IosHandler { postMessage(value: unknown): Promise<unknown> }
declare global {
  interface Window {
    webcrmPort?: AndroidPort;
    webcrmEvent?: (event: NativeEvent) => void;
    webkit?: { messageHandlers?: { webcrm?: IosHandler } };
  }
}

const waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
let counter = 0;
let listener: (event: NativeEvent) => void = () => undefined;

export function onNativeEvent(callback: (event: NativeEvent) => void): void {
  listener = callback;
  window.webcrmEvent = (event) => listener(event);
  if (window.webkit?.messageHandlers?.webcrm) {
    watchTouches(document);
    window.webcrmEvent = (event) => whenCalm(() => listener(event));
  }
  if (window.webcrmPort) {
    window.webcrmPort.onmessage = ({ data }) => {
      const message = JSON.parse(data) as { event?: NativeEvent; id?: number; result?: unknown; error?: string };
      if (message.event) return listener(message.event);
      const call = waiting.get(message.id ?? -1);
      waiting.delete(message.id ?? -1);
      if (message.error) call?.reject(new Error(message.error));
      else call?.resolve(message.result ?? null);
    };
  }
}

export function native<M extends Method>(method: M, args: Methods[M][0]): Promise<Methods[M][1]> {
  const ios = window.webkit?.messageHandlers?.webcrm;
  if (ios) {
    return new Promise((resolve, reject) => {
      ios.postMessage({ method, args }).then((value) => whenCalm(() => resolve(value as Methods[M][1])), (error: Error) => whenCalm(() => reject(error)));
    });
  }
  const port = window.webcrmPort;
  if (!port) return Promise.reject(new Error('Không có cầu nối với ứng dụng'));
  return new Promise((resolve, reject) => {
    const id = ++counter;
    waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
    port.postMessage(JSON.stringify({ id, method, args }));
  });
}

/** Cho các lệnh không cần đợi: lỗi được ghi lại chứ không làm hỏng giao diện. */
export function send<M extends Method>(method: M, args: Methods[M][0]): void {
  native(method, args).catch((error: unknown) => console.error(`[webcrm] ${method}:`, error));
}

const readers = new Map<string, (text: string) => void>();
/** Nghe các dòng của một yêu cầu đang chạy. Trả về hàm thôi nghe. */
export function onLines(id: string, read: (text: string) => void): () => void {
  readers.set(id, read);
  return () => void readers.delete(id);
}
const meters = new Map<string, (received: number, total: number) => void>();
export function onReceived(id: string, read: (received: number, total: number) => void): () => void {
  meters.set(id, read);
  return () => void meters.delete(id);
}
export const pushReceived = (id: string, received: number, total: number): void => meters.get(id)?.(received, total);
export const pushLines = (id: string, text: string): void => readers.get(id)?.(text);
