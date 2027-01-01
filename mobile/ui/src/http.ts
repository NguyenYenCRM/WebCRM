import { native, onLines } from './native';

let counter = 0;

/** Kiểu `fetch` chạy qua phần native: không cookie, không bị CORS, chỉ https. `stream`: đọc dần câu trả lời. */
export async function nativeFetch(url: string, init: { method?: string | undefined; headers?: HeadersInit | undefined; body?: unknown; signal?: AbortSignal | null | undefined }, stream = false): Promise<Response> {
  const { signal } = init;
  const aborted = (): unknown => signal?.reason ?? new DOMException('Đã hủy', 'AbortError');
  if (signal?.aborted) throw aborted();
  const id = `r${++counter}`;
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((value, name) => { headers[name] = value; });
  let feed: ReadableStreamDefaultController<Uint8Array> | null = null;
  const body = stream ? new ReadableStream<Uint8Array>({ start: (controller) => { feed = controller; }, cancel: () => { feed = null; void native('requestCancel', { id }).catch(() => undefined); } }) : null;
  const encoder = new TextEncoder();
  let started: (() => void) | null = null;
  const first = new Promise<null>((resolve) => { started = () => resolve(null); });
  const stop = onLines(id, (text) => {
    started?.();
    feed?.enqueue(encoder.encode(text));
  });
  const cancelled = new Promise<never>((_, reject) => signal?.addEventListener('abort', () => {
    void native('requestCancel', { id }).catch(() => undefined);
    try { feed?.error(aborted()); } catch { /* Luồng đã đóng. */ }
    reject(aborted());
  }, { once: true }));
  cancelled.catch(() => undefined);
  const done = native('request', { id, method: init.method ?? 'GET', url, headers, body: typeof init.body === 'string' ? init.body : null, stream });
  const ended = done.then(
    (answer) => { stop(); if (answer.status < 400) try { feed?.close(); } catch { /* Đã hủy. */ } return answer; },
    (error: unknown) => { stop(); try { feed?.error(error); } catch { /* Đã hủy. */ } throw error; }
  );
  ended.catch(() => undefined);
  // Máy chủ bắt đầu gửi dòng đầu tiên nghĩa là đã nhận yêu cầu.
  const answer = await Promise.race([ended, cancelled, ...(stream ? [first] : [])]);
  if (!answer) return new Response(body, { status: 200 });
  const empty = answer.status === 204 || answer.status === 304;
  return new Response(stream && answer.status < 400 ? body : empty ? null : answer.text, { status: answer.status });
}
