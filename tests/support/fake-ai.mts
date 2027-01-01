/** Dịch vụ AI giả: trả lời theo định dạng luồng của OpenAI (Gemini, OpenAI, Ollama) và của Anthropic. */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export const GOOD_KEY = 'khoa-dung-de-thu-123';
export interface FakeAi {
  url: string;
  requests: { path: string; headers: Record<string, unknown>; body: { model?: string; system?: string; messages?: { role: string; content: string }[] } & Record<string, unknown> }[];
  answer: string[];
  /** Mã lỗi cho lượt hỏi kế tiếp; 0 là bình thường. */
  fail: number;
  /** Gửi phần đầu rồi để treo. */
  hang: boolean;
  close(): void;
}

export async function startFakeAi(): Promise<FakeAi> {
  const fake: FakeAi = { url: '', requests: [], answer: ['Xin ', 'chào **bạn**.'], fail: 0, hang: false, close: () => { server.closeAllConnections(); server.close(); } };
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c)).on('end', () => {
      const path = new URL(req.url!, 'http://x').pathname;
      const raw = Buffer.concat(chunks).toString('utf8');
      fake.requests.push({ path, headers: req.headers, body: raw ? JSON.parse(raw) : {} });
      const claude = path.startsWith('/claude');
      const key = String(req.headers['authorization'] ?? '').replace('Bearer ', '');
      const json = (status: number, body: unknown): void => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (!path.startsWith('/local') && key !== GOOD_KEY) return json(path.startsWith('/gemini') ? 400 : 401, [{ error: { message: 'API key not valid. Please pass a valid API key.' } }]);
      if (path.endsWith('/models')) {
        const ids = claude ? ['claude-opus-5-6', 'claude-haiku-5-5'] : path.startsWith('/local') ? ['qwen3:8b'] : ['models/gemini-3.8-flash', 'models/gemini-3.5-flash-lite', 'models/gemini-2.5-flash-image'];
        return json(200, { data: ids.map((id) => ({ id, type: 'model' })), has_more: false });
      }
      if (fake.fail) return json(fake.fail, { error: { message: 'quota' } });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (data: { type?: string } | string): void => void res.write(`${typeof data === 'object' && data.type ? `event: ${data.type}\n` : ''}data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`);
      const pieces = fake.hang ? fake.answer.slice(0, 1) : fake.answer;
      if (claude) {
        send({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } } as never);
        send({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } as never);
        for (const text of pieces) send({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } as never);
        if (fake.hang) return;
        send({ type: 'content_block_stop', index: 0 } as never);
        send({ type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 2 } } as never);
        send({ type: 'message_stop' });
      } else {
        for (const content of pieces) send({ choices: [{ index: 0, delta: { content }, finish_reason: null }] } as never);
        if (fake.hang) return;
        send({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] } as never);
        send('[DONE]');
      }
      res.end();
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return fake;
}

/** Địa chỉ thật của từng dịch vụ và chỗ thay thế trên máy chủ giả. */
export const ROUTES: [string, string][] = [
  ['https://generativelanguage.googleapis.com/v1beta/openai', '/gemini'], ['https://api.openai.com/v1', '/openai'],
  ['http://127.0.0.1:11434/v1', '/local'], ['https://api.anthropic.com', '/claude']
];
export function reroute(url: string, base: string): string {
  const route = ROUTES.find(([real]) => url.startsWith(real));
  if (!route) throw new Error(`Gọi tới địa chỉ lạ: ${url}`);
  return base + route[1] + url.slice(route[0].length);
}
