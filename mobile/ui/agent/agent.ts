/**
 * Chạy trong mỗi trang web của bản điện thoại, từ lúc trang mới bắt đầu. Nhận lệnh từ giao diện qua một đường dây mà phần native giữ:
 * trên iPhone ở "thế giới" riêng, trên Android ở chung với mã của trang, nên đường dây được cất vào đây rồi xóa khỏi window ngay.
 * File này được gói thành một chuỗi (xem vite.config.mts) và không được để lại gì mà trang nhìn thấy.
 */
import { installPageTranslator, type PageTranslator } from '../../../electron/main/translate/page-script';
import { readText } from '../../../electron/main/ai/page-text';
import { watchLogins, type LoginWatcher } from '../../../shared/login-form';
import type { PageFill } from '../../../shared/page-passwords';
import type { AgentCalls, FromPage, ToPage } from '../src/page-messages';
import { createHider } from './hide';

interface Line { postMessage(text: string): void; onmessage?: ((event: { data: string }) => void) | null }
type Scope = typeof globalThis & {
  webcrmPage?: Line;
  webcrmReceive?: (text: string) => void;
  webkit?: { messageHandlers?: { webcrmPage?: Line } };
  webcrmTranslator?: PageTranslator;
};

(() => {
  const scope = globalThis as Scope;
  const android = scope.webcrmPage;
  if (android) delete scope.webcrmPage;
  const line = android ?? scope.webkit?.messageHandlers?.webcrmPage;
  // Khung nhúng không có phần này: mật khẩu, bản dịch và việc ẩn quảng cáo chỉ dành cho trang chính.
  if (!line || window !== window.top || !/^https?:$/.test(location.protocol)) return;
  const { parse, stringify } = JSON;
  const text = (value: unknown): string => String(value);
  /** Phân biệt trang này với trang trước và sau nó trong cùng một tab. */
  const doc = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const post = (message: FromPage): void => line.postMessage(stringify({ ...message, doc }));

  let answerForm: ((fill: PageFill | null) => void) | null = null;
  let logins: LoginWatcher | null = null;
  const hider = createHider((tokens) => post({ t: 'tokens', tokens }));

  const translator = (): PageTranslator => {
    installPageTranslator();
    return scope.webcrmTranslator!;
  };
  const calls: { [K in keyof AgentCalls]: (...args: AgentCalls[K][0]) => AgentCalls[K][1] | Promise<AgentCalls[K][1]> } = {
    read: () => readText(),
    probe: () => {
      // Trang lấy lại từ bộ nhớ khi bấm Quay lại có thể vẫn đang mang bản dịch cũ.
      translator().restore();
      return translator().probe();
    },
    translate: (source, target) => { translator().start(source, target); return null; },
    next: (wait) => translator().next(wait),
    put: (items) => { translator().put(items); return null; },
    restore: () => { scope.webcrmTranslator?.restore(); return null; }
  };

  const receive = (raw: string): void => {
    const message = parse(raw) as ToPage;
    if (message.doc !== doc) return;
    switch (message.t) {
      case 'hide': return hider.add(message.css, message.more);
      case 'passwords':
        logins ??= watchLogins({
          form: (form) => new Promise((done) => {
            answerForm?.(null);
            answerForm = done;
            post({ t: 'form', form });
          }),
          gone: () => post({ t: 'gone' }),
          field: ({ kind, empty }) => post({ t: 'field', kind, empty }),
          typing: () => undefined,
          submit: (submit) => post({ t: 'submit', submit }),
          username: (value) => post({ t: 'username', value }),
          zoom: () => 1
        });
        return;
      case 'form':
        answerForm?.(message.fill);
        answerForm = null;
        return;
      case 'fill': return logins?.fill(message.fill);
      case 'generated': return logins?.generated(message.password);
      case 'call': {
        const { id } = message;
        const fail = (error: unknown): void => post({ t: 'reply', id, error: error instanceof Error ? error.message : text(error) });
        try {
          const call = calls[message.name] as (...args: unknown[]) => unknown;
          Promise.resolve(call(...message.args)).then((value) => post({ t: 'reply', id, value: value ?? null }), fail);
        } catch (error) {
          fail(error);
        }
      }
    }
  };
  if (android) android.onmessage = ({ data }) => receive(data);
  else scope.webcrmReceive = receive;
  const hello = (): void => post({ t: 'hello' });
  // Trang được lấy lại nguyên vẹn khi bấm Quay lại: nối lại đường dây.
  window.addEventListener('pageshow', (e) => { if (e.persisted) hello(); });
  hello();
})();
