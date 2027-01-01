/**
 * Máy chủ đồng bộ giả, trả lời như Supabase với server/supabase.sql, dữ liệu nằm trong bộ nhớ.
 * Đã so với Supabase Auth và PostgREST thật ngày 31/12/2026 bằng chính tests/e2e/sync.mts (đặt WEBCRM_SYNC_URL và WEBCRM_SYNC_KEY).
 */
import { createHash, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export const FAKE_KEY = 'sb_publishable_localtest123';
type Row = Record<string, unknown> & { id: string; seq: number };

/** Phần dữ liệu của một tài khoản; giống hàm webcrm_push. */
export class FakeAccount {
  rows = new Map<string, Row>();
  seq = 0;

  pull(seq: number, id: string | null, limit: number): Row[] {
    return [...this.rows.values()]
      .filter((r) => r.seq > seq || (id !== null && r.seq === seq && r.id > id))
      .sort((a, b) => a.seq - b.seq || (a.id < b.id ? -1 : 1)).slice(0, limit).map((r) => ({ ...r }));
  }

  push(items: Row[]): { seq: number; conflicts: string[] } {
    this.seq += 1;
    const conflicts: string[] = [];
    for (const item of items) {
      const old = this.rows.get(item.id);
      if ((old?.seq ?? 0) !== item.seq) conflicts.push(item.id);
      else this.rows.set(item.id, { ...item, icon: item['deleted'] ? null : item['icon'] ?? old?.['icon'] ?? null, seq: this.seq });
    }
    return { seq: this.seq, conflicts };
  }
}

export interface FakeSupabase {
  url: string;
  /** Gửi được thư: tài khoản mới phải nhập mã, và đăng nhập bằng mã được. */
  mail: boolean;
  /** Email của người đang đăng nhập Google trong trình duyệt của máy; null là chưa bật Google. */
  google: string | null;
  /** Mã mới nhất đã "gửi" cho từng email. */
  codes: Map<string, string>;
  requests: { method: string; path: string; headers: Record<string, unknown>; body: string }[];
  /** Mã trạng thái trả về cho mọi yêu cầu; 0 là hoạt động bình thường, -1 là ngắt kết nối. */
  fail: number;
  close(): void;
}

export async function startFakeSupabase(): Promise<FakeSupabase> {
  const users = new Map<string, { id: string; password: string; account: FakeAccount }>();
  const access = new Map<string, string>();
  const refresh = new Map<string, string>();
  const fake: FakeSupabase = { url: '', mail: false, google: null, codes: new Map(), requests: [], fail: 0, close: () => { server.closeAllConnections(); server.close(); } };
  const issue = (email: string): object => {
    const [a, r] = [`a.${randomUUID()}`, randomUUID()];
    access.set(a, email);
    refresh.set(r, email);
    return { access_token: a, refresh_token: r, expires_in: 3600, user: { id: users.get(email)!.id, email } };
  };
  /** Tài khoản đang chờ nhập mã. */
  const waiting = new Map<string, string>();
  const grants = new Map<string, { email: string; challenge: string }>();
  const send = (email: string): void => void fake.codes.set(email, String(Math.floor(100_000 + Math.random() * 900_000)));
  const create = (email: string, password: string): void => void users.set(email, { id: randomUUID(), password, account: new FakeAccount() });
  const answer = (path: URL, headers: Record<string, unknown>, body: Record<string, unknown>): [number, unknown] => {
    // Trình duyệt của máy mở trang này nên không có khóa.
    if (path.pathname === '/auth/v1/authorize') {
      const code = randomUUID();
      grants.set(code, { email: fake.google!, challenge: path.searchParams.get('code_challenge')! });
      return [302, `${path.searchParams.get('redirect_to')}?code=${code}`];
    }
    if (headers['apikey'] !== FAKE_KEY) return [401, { message: 'Invalid API key' }];
    const email = String(body['email'] ?? '').toLowerCase();
    if (path.pathname === '/auth/v1/signup') {
      if (users.has(email) && fake.mail) return [200, { id: randomUUID(), email, identities: [] }];
      if (users.has(email)) return [422, { code: 422, error_code: 'user_already_exists', msg: 'User already registered' }];
      if (fake.mail) {
        waiting.set(email, String(body['password']));
        send(email);
        return [200, { id: randomUUID(), email, identities: [{ provider: 'email' }] }];
      }
      create(email, String(body['password']));
      return [200, issue(email)];
    }
    if (path.pathname === '/auth/v1/settings') return [200, { external: { email: true, google: fake.google !== null }, mailer_autoconfirm: !fake.mail }];
    if (path.pathname === '/auth/v1/otp') return send(email), [200, {}];
    if (path.pathname === '/auth/v1/verify') {
      if (!fake.codes.has(email) || fake.codes.get(email) !== body['token']) return [403, { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' }];
      fake.codes.delete(email);
      if (!users.has(email)) create(email, waiting.get(email) ?? randomUUID());
      return [200, issue(email)];
    }
    if (path.pathname === '/auth/v1/token') {
      if (path.searchParams.get('grant_type') === 'pkce') {
        const grant = grants.get(String(body['auth_code']));
        if (!grant || createHash('sha256').update(String(body['code_verifier'])).digest('base64url') !== grant.challenge) return [400, { code: 400, error_code: 'bad_code_verifier' }];
        if (!users.has(grant.email)) create(grant.email, randomUUID());
        return [200, issue(grant.email)];
      }
      if (path.searchParams.get('grant_type') === 'refresh_token') {
        const owner = refresh.get(String(body['refresh_token']));
        refresh.delete(String(body['refresh_token']));
        return owner ? [200, issue(owner)] : [400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }];
      }
      if (users.get(email)?.password !== body['password']) return [400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }];
      return [200, issue(email)];
    }
    const token = String(headers['authorization'] ?? '').replace('Bearer ', '');
    const user = users.get(access.get(token) ?? '');
    if (!user) return [401, { code: 'PGRST301', message: 'JWT expired' }];
    if (path.pathname === '/auth/v1/logout') return access.delete(token), [204, null];
    if (path.pathname === '/rest/v1/rpc/webcrm_push') return [200, user.account.push(body['items'] as Row[])];
    if (path.pathname === '/rest/v1/webcrm_bookmarks') {
      const both = /^\(seq\.gt\.(\d+),and\(seq\.eq\.\d+,id\.gt\.([\w-]+)\)\)$/.exec(path.searchParams.get('or') ?? '');
      const seq = Number(both?.[1] ?? /^gt\.(\d+)$/.exec(path.searchParams.get('seq') ?? '')![1]);
      return [200, user.account.pull(seq, both?.[2] ?? null, Number(path.searchParams.get('limit')))];
    }
    return [404, { code: 'PGRST205' }];
  };
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c)).on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      fake.requests.push({ method: req.method!, path: req.url!, headers: req.headers, body });
      if (fake.fail < 0) return void req.socket.destroy();
      const [status, reply] = fake.fail ? [fake.fail, null] : answer(new URL(req.url!, 'http://x'), req.headers, body ? JSON.parse(body) as Record<string, unknown> : {});
      if (status === 302) return void res.writeHead(302, { location: String(reply) }).end();
      res.writeHead(status, { 'content-type': 'application/json' }).end(reply === null ? '' : JSON.stringify(reply));
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return fake;
}
