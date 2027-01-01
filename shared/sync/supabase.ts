/** Nói chuyện với Supabase bằng HTTP thuần, để dùng chung được giữa máy tính và điện thoại. */
import type { Provider, SignInMethods } from './api';
import type { SyncServer } from './engine';
import { isRoot, type PushItem, type RemoteItem } from './merge';

export interface ServerConfig {
  url: string;
  /** Khóa công khai (publishable). Nó chỉ cho biết là dự án nào; quyền đọc do máy chủ kiểm tra theo tài khoản. */
  key: string;
}
export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  /** Mili giây từ 1970. */
  expiresAt: number;
  userId: string;
  email: string;
  /** Ảnh mà Google đưa kèm khi đăng nhập. */
  photoUrl?: string;
}
export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal }) => Promise<Response>;

/** Câu dành cho người dùng. `kind` cho biết phải làm gì tiếp. */
export class SyncError extends Error {
  constructor(message: string, readonly kind: 'input' | 'offline' | 'signed-out' | 'server' = 'server', readonly code = '') {
    super(message);
  }
}

const TIMEOUT_MS = 30_000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Kiểm tra địa chỉ và khóa. Từ chối khóa bí mật, vì ai có nó đều đọc được dữ liệu của mọi tài khoản. */
export function parseServer(url: unknown, key: unknown): ServerConfig {
  if (typeof url !== 'string' || typeof key !== 'string') throw new SyncError('Thiếu địa chỉ máy chủ hoặc khóa công khai.', 'input');
  const trimmed = key.trim();
  let address: URL;
  try {
    address = new URL(url.trim());
  } catch {
    throw new SyncError('Địa chỉ máy chủ không hợp lệ. Ví dụ: https://ten-du-an.supabase.co', 'input');
  }
  const local = address.hostname === '127.0.0.1' || address.hostname === 'localhost';
  if (address.protocol !== 'https:' && !(local && address.protocol === 'http:')) throw new SyncError('Địa chỉ máy chủ phải bắt đầu bằng https://', 'input');
  if (trimmed.startsWith('sb_secret_') || roleOf(trimmed) === 'service_role') {
    throw new SyncError('Đây là khóa bí mật, không được đưa vào ứng dụng. Hãy dùng khóa công khai (publishable).', 'input');
  }
  if (!/^(sb_publishable_[\w-]{10,200}|eyJ[\w-]+\.[\w-]+\.[\w-]+)$/.test(trimmed)) throw new SyncError('Khóa công khai không đúng dạng. Khóa thường bắt đầu bằng sb_publishable_', 'input');
  return { url: address.origin, key: trimmed };
}

function roleOf(jwt: string): unknown {
  try {
    return (JSON.parse(atob(jwt.split('.')[1]!.replaceAll('-', '+').replaceAll('_', '/'))) as { role?: unknown }).role;
  } catch {
    return undefined;
  }
}

const WRONG_PASSWORD = 'Email này đã có tài khoản WebCRM nhưng mật khẩu không đúng. Hãy dùng mật khẩu đã gõ ở lần đăng nhập đầu tiên.';
const AUTH_MESSAGES: Record<string, string> = {
  invalid_credentials: WRONG_PASSWORD,
  email_not_confirmed: 'Email này chưa được xác nhận. Hãy đăng nhập bằng mã gửi qua email.',
  user_already_exists: WRONG_PASSWORD,
  email_exists: WRONG_PASSWORD,
  otp_expired: 'Mã không đúng hoặc đã hết hạn. Hãy xem lại thư mới nhất, hoặc gửi mã khác.',
  weak_password: 'Mật khẩu quá yếu. Hãy dùng mật khẩu dài hơn, có cả chữ và số.',
  signup_disabled: 'Máy chủ không cho tự tạo tài khoản. Hãy nhờ người quản lý máy chủ tạo giúp.',
  email_provider_disabled: 'Máy chủ chưa bật đăng nhập bằng email.',
  email_address_invalid: 'Địa chỉ email không hợp lệ.',
  email_address_not_authorized: 'Máy chủ chưa gửi được thư tới địa chỉ này. Người quản lý cần cài dịch vụ gửi thư.',
  over_email_send_rate_limit: 'Máy chủ vừa gửi thư, hoặc đã gửi quá nhiều thư. Hãy chờ ít nhất một phút rồi gửi lại.',
  over_request_rate_limit: 'Bạn đã thử quá nhiều lần. Hãy chờ vài phút.',
  user_banned: 'Tài khoản này đã bị khóa.'
};
const NEEDS_LOGIN = new Set(['refresh_token_not_found', 'refresh_token_already_used', 'session_not_found', 'session_expired', 'user_not_found', 'user_banned']);

interface Reply {
  status: number;
  body: unknown;
}

export class SupabaseClient {
  constructor(readonly config: ServerConfig, private readonly fetch: Fetch, private readonly now: () => number = Date.now) {}

  /**
   * Máy chủ không nói email đã có tài khoản hay chưa, chỉ nói không khớp. Thử tạo tài khoản thì biết:
   * tạo được là lần đầu, còn bị từ chối vì đã có là sai mật khẩu. null như signUp.
   */
  async signInOrUp(email: string, password: string): Promise<AuthSession | null> {
    try {
      return await this.signIn(email, password);
    } catch (error) {
      if (!(error instanceof SyncError) || error.code !== 'invalid_credentials') throw error;
      if (password.length < 8) throw new SyncError('Mật khẩu không đúng. Nếu đăng nhập lần đầu, hãy đặt mật khẩu ít nhất 8 ký tự.', 'input');
      return this.signUp(email, password);
    }
  }

  async signIn(email: string, password: string): Promise<AuthSession> {
    return this.session(await this.auth('token?grant_type=password', { email, password }));
  }

  /** null: máy chủ đã gửi mã xác nhận tới email. */
  async signUp(email: string, password: string): Promise<AuthSession | null> {
    const reply = await this.auth('signup', { email, password });
    const body = object(reply.body);
    if (body['access_token']) return this.session(reply);
    // Khi bật xác nhận email, máy chủ trả lời như đã tạo xong dù email đã có chủ, và không gửi thư nào.
    if (Array.isArray(body['identities']) && body['identities'].length === 0) throw new SyncError(WRONG_PASSWORD, 'input');
    return null;
  }

  /** Những cách đăng nhập máy chủ đang bật. Nhờ vậy bật thêm ở trang quản lý thì mọi bản cài tự có, không cần phát hành lại. */
  async methods(): Promise<SignInMethods> {
    const reply = await this.request('auth/v1/settings', { method: 'GET' });
    if (reply.status !== 200) throw this.failure(reply);
    const settings = object(reply.body);
    const { email, google, azure } = object(settings['external']);
    // Máy chủ chỉ bật "Confirm email" sau khi đã gắn dịch vụ gửi thư (docs/DONG_BO.md), nên đó là dấu hiệu gửi được mã.
    return { password: email !== false, code: email === true && settings['mailer_autoconfirm'] === false, google: google === true, microsoft: azure === true };
  }

  /** Trang đăng nhập để mở trong trình duyệt của máy. */
  providerAddress(provider: Provider, redirect: string, challenge: string): string {
    const query = new URLSearchParams({
      provider: provider === 'microsoft' ? 'azure' : provider, redirect_to: redirect, code_challenge: challenge, code_challenge_method: 's256',
      ...(provider === 'microsoft' ? { scopes: 'email' } : {})
    });
    return `${this.config.url}/auth/v1/authorize?${query}`;
  }

  async signInWithProvider(code: string, verifier: string): Promise<AuthSession> {
    return this.session(await this.auth('token?grant_type=pkce', { auth_code: code, code_verifier: verifier }));
  }

  async sendCode(email: string): Promise<void> {
    await this.auth('otp', { email, create_user: true });
  }

  /** Dùng cho cả mã đăng nhập và mã xác nhận tài khoản mới. */
  async signInWithCode(email: string, code: string): Promise<AuthSession> {
    return this.session(await this.auth('verify', { type: 'email', email, token: code }));
  }

  async refresh(session: AuthSession): Promise<AuthSession> {
    return this.session(await this.auth('token?grant_type=refresh_token', { refresh_token: session.refreshToken }));
  }

  async signOut(session: AuthSession): Promise<void> {
    await this.request('auth/v1/logout?scope=local', { method: 'POST', token: session.accessToken });
  }

  /** `token` được gọi trước mỗi yêu cầu, để luôn dùng mã truy cập còn hạn. */
  bookmarks(token: () => Promise<string>): SyncServer {
    return {
      pull: async ({ seq, id }, limit) => {
        const after = id === null ? `seq=gt.${seq}` : `or=(seq.gt.${seq},and(seq.eq.${seq},id.gt.${id}))`;
        const reply = await this.request(`rest/v1/webcrm_bookmarks?select=*&${after}&order=seq,id&limit=${limit}`, { method: 'GET', token: await token() });
        const rows = this.data(reply);
        if (!Array.isArray(rows)) throw new SyncError('Máy chủ trả lời không đúng dạng.');
        return rows.map(parseItem);
      },
      push: async (items) => {
        const reply = await this.request('rest/v1/rpc/webcrm_push', { method: 'POST', token: await token(), body: { items: items.map(toWire) } });
        const { seq, conflicts } = object(this.data(reply));
        if (typeof seq !== 'number' || !Array.isArray(conflicts)) throw new SyncError('Máy chủ trả lời không đúng dạng.');
        return { seq, conflicts: conflicts.map(String) };
      }
    };
  }

  private async auth(path: string, body: object): Promise<Reply> {
    const reply = await this.request(`auth/v1/${path}`, { method: 'POST', body });
    if (reply.status < 400) return reply;
    const problem = object(reply.body);
    const code = String(problem['error_code'] ?? problem['error'] ?? '');
    if (NEEDS_LOGIN.has(code) || (path.includes('refresh_token') && [400, 401, 403].includes(reply.status))) {
      throw new SyncError('Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.', 'signed-out');
    }
    const message = AUTH_MESSAGES[code] ?? (reply.status === 429 ? AUTH_MESSAGES['over_request_rate_limit'] : undefined);
    if (message) throw new SyncError(message, 'input', code);
    throw this.failure(reply);
  }

  private data(reply: Reply): unknown {
    if (reply.status < 400) return reply.body;
    const code = String(object(reply.body)['code'] ?? '');
    if (['PGRST202', 'PGRST205', '42P01', '42883'].includes(code)) throw new SyncError('Máy chủ chưa được cài đặt cho WebCRM. Hãy chạy file supabase.sql trong mục SQL Editor.');
    if (code === '54000') throw new SyncError('Tài khoản đã đầy, không đồng bộ thêm được.');
    if (reply.status === 401) throw new SyncError('Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.', 'signed-out');
    throw this.failure(reply);
  }

  private failure({ status }: Reply): SyncError {
    if (status === 401 || status === 403) return new SyncError('Máy chủ từ chối khóa công khai. Hãy kiểm tra lại địa chỉ và khóa.');
    if (status === 540) return new SyncError('Dự án Supabase đang tạm dừng. Hãy mở trang quản lý Supabase để bật lại.');
    return new SyncError(`Máy chủ đồng bộ báo lỗi ${status}. WebCRM sẽ thử lại sau.`);
  }

  private session(reply: Reply): AuthSession {
    const body = object(reply.body);
    const user = object(body['user']);
    const { access_token: accessToken, refresh_token: refreshToken, expires_in: lifetime } = body;
    if (typeof accessToken !== 'string' || typeof refreshToken !== 'string' || typeof user['id'] !== 'string' || !UUID.test(user['id'])) {
      throw new SyncError('Máy chủ trả lời không đúng dạng.');
    }
    // Tính theo đồng hồ của máy này, vì đồng hồ máy chủ có thể lệch.
    const expiresAt = this.now() + (typeof lifetime === 'number' ? lifetime : 3600) * 1000;
    const photo = object(user['user_metadata'])['avatar_url'];
    return {
      accessToken, refreshToken, expiresAt, userId: user['id'], email: typeof user['email'] === 'string' ? user['email'] : '',
      ...(typeof photo === 'string' ? { photoUrl: photo } : {})
    };
  }

  private async request(path: string, { method, token, body }: { method: string; token?: string; body?: object }): Promise<Reply> {
    const headers: Record<string, string> = { apikey: this.config.key, Accept: 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (body) headers['Content-Type'] = 'application/json';
    try {
      const response = await this.fetch(`${this.config.url}/${path}`, {
        method, headers, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      const text = await response.text();
      let parsed: unknown = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        // Trang báo lỗi của tầng mạng không phải JSON.
      }
      return { status: response.status, body: parsed };
    } catch {
      throw new SyncError('Không kết nối được tới máy chủ đồng bộ. WebCRM sẽ thử lại khi có mạng.', 'offline');
    }
  }
}

function object(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
}

function toWire({ id, kind, parent, title, url, icon, rank, createdAt, editedAt, deleted, seq }: PushItem): object {
  // PostgreSQL từ chối ký tự rỗng và nửa ký tự emoji; một tiêu đề hỏng không được chặn cả lượt gửi.
  return { id, kind, parent, title: title.replaceAll('\0', '').toWellFormed(), url, icon, rank, created_at: createdAt, edited_at: editedAt, deleted, seq };
}

function parseItem(value: unknown): RemoteItem {
  const r = object(value);
  const { id, kind, parent, title, url, icon, rank, created_at: createdAt, edited_at: editedAt, deleted, seq } = r;
  const ok = typeof id === 'string' && UUID.test(id) && (kind === 'folder' || kind === 'bookmark') &&
    typeof parent === 'string' && (isRoot(parent) || UUID.test(parent)) && typeof title === 'string' && typeof url === 'string' &&
    (icon === null || typeof icon === 'string') && typeof rank === 'string' && /^[0-9A-Za-z]+$/.test(rank) &&
    Number.isSafeInteger(createdAt) && Number.isSafeInteger(editedAt) && typeof deleted === 'boolean' && Number.isSafeInteger(seq);
  if (!ok) throw new SyncError('Máy chủ gửi về một dấu trang không đúng dạng.');
  // PostgreSQL từ chối ký tự rỗng và nửa ký tự emoji; một tiêu đề hỏng không được chặn cả lượt gửi.
  return { id, kind, parent, title: title.replaceAll('\0', '').toWellFormed(), url, icon, rank, createdAt: createdAt as number, editedAt: editedAt as number, deleted, seq: seq as number };
}
