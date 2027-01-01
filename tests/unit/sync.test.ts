import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebCrmData, type BookmarkTree, type ProfileStore } from '../../electron/database';
import { syncOnce, type SyncServer } from '../../shared/sync/engine';
import type { RemoteItem } from '../../shared/sync/merge';
import { assignRanks, between, compareRanked } from '../../shared/sync/rank';
import { parseServer, SupabaseClient } from '../../shared/sync/supabase';
import { FakeAccount } from '../support/fake-supabase.mts';

let dir: string;
let clock: number;
let account: FakeAccount;
let machines: Machine[];

class Machine {
  readonly data: WebCrmData;
  readonly store: ProfileStore;
  constructor(name: string) {
    this.data = WebCrmData.open(join(dir, `${name}.db`), { now: () => clock });
    this.store = this.data.forProfile('default');
    this.store.sync.link('máy chủ#tôi');
    machines.push(this);
  }
  get marks() { return this.store.bookmarks; }
  get bar() { return this.marks.root('bar').id; }
  get other() { return this.marks.root('other').id; }
  sync(server = serverOf(account)) { return syncOnce(this.store.sync, server); }
  add(title: string, folderId = this.bar, index?: number) {
    return this.marks.add({ url: `https://${title}.vn/`, title, folderId, ...(index === undefined ? {} : { index }) });
  }
  find(title: string) { return this.marks.search(title)[0]!; }
  folder(title: string) { return this.marks.searchFolders(title)[0]!; }
  tree() { return this.marks.tree().map(show); }
}
type Shown = string | [string, Shown[]];
const show = (t: BookmarkTree): Shown => [t.title, t.children.map((c) => (c.type === 'folder' ? show(c) : `${c.title} ${c.url}`))];
const titles = (m: Machine, folder = m.bar): string[] => m.marks.children(folder).map((n) => n.title);

/** Đi qua JSON như mạng thật. */
function serverOf(target: FakeAccount, limit?: number): SyncServer {
  const copy = <T,>(v: unknown): T => JSON.parse(JSON.stringify(v)) as T;
  return {
    pull: async ({ seq, id }, n) => copy<RemoteItem[]>(target.pull(seq, id, limit ?? n)),
    push: async (items) => target.push(copy(items))
  };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'webcrm-sync-'));
  clock = 1_800_000_000_000;
  account = new FakeAccount();
  machines = [];
});
afterEach(() => {
  for (const m of machines) m.data.close();
  rmSync(dir, { recursive: true, force: true });
});
/** Hai máy đã khớp nhau: thanh dấu trang có a, b và thư mục T chứa c. */
async function pair(): Promise<[Machine, Machine]> {
  const [a, b] = [new Machine('a'), new Machine('b')];
  a.add('a');
  a.add('b');
  a.add('c', a.marks.createFolder({ title: 'T' }).id);
  await a.sync();
  await b.sync();
  return [a, b];
}
async function settle(...list: Machine[]): Promise<void> {
  for (let i = 0; i < 2; i++) for (const m of list) await m.sync();
}

describe('thứ tự', () => {
  it('luôn chen được vào giữa', () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const ranks = [between(null, null)];
    for (let i = 0; i < 3000; i++) {
      const at = random(4) === 0 ? 0 : random(3) === 0 ? ranks.length : random(ranks.length + 1);
      const [low, high] = [ranks[at - 1] ?? null, ranks[at] ?? null];
      const rank = between(low, high);
      expect((low === null || low < rank) && (high === null || rank < high), `${low} ${rank} ${high}`).toBe(true);
      ranks.splice(at, 0, rank);
    }
    expect(Math.max(...ranks.map((r) => r.length))).toBeLessThan(100);
  });
  it('chỉ đổi mục vừa chuyển, và xử lý được hai mục trùng rank', () => {
    const items = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, rank: `U00${i}` }));
    const moved = assignRanks([items[3]!, items[0]!, items[1]!, items[2]!]);
    expect([...moved].filter(([id, rank]) => items.find((i) => i.id === id)!.rank !== rank).map(([id]) => id)).toEqual(['d']);
    const tied = assignRanks([{ id: 'a', rank: 'U' }, { id: 'x', rank: null }, { id: 'b', rank: 'U' }]);
    expect([...tied].map(([id, rank]) => ({ id, rank })).sort(compareRanked).map((i) => i.id)).toEqual(['a', 'x', 'b']);
  });
});

describe('hai máy', () => {
  it('máy mới đăng nhập thấy ngay thanh dấu trang của máy kia, đúng thứ tự và thư mục', async () => {
    const [a, b] = await pair();
    expect(b.tree()).toEqual(a.tree());
    expect(titles(b)).toEqual(['a', 'b', 'T']);
  });
  it('không có gì đổi thì không gửi gì', async () => {
    const [a, b] = await pair();
    const { seq } = account;
    await settle(a, b);
    expect(account.seq).toBe(seq);
  });
  it('lần đầu đăng nhập: gộp hai bên, mục trùng chỉ còn một', async () => {
    const [a, b] = [new Machine('a'), new Machine('b')];
    a.add('chung');
    a.add('a', a.marks.createFolder({ title: 'Báo' }).id);
    b.add('riêng');
    b.add('chung');
    b.add('b', b.marks.createFolder({ title: 'Báo' }).id);
    await settle(a, b);
    expect(titles(a)).toEqual(['chung', 'Báo', 'riêng']);
    expect(titles(a, a.folder('Báo').id)).toEqual(['a', 'b']);
    expect(b.tree()).toEqual(a.tree());
  });
  it('một máy đổi tên, máy kia chuyển thư mục: giữ cả hai', async () => {
    const [a, b] = await pair();
    a.marks.update(a.find('a').id, { title: 'tên mới' });
    b.marks.move(b.find('a'), b.folder('T').id);
    await settle(a, b);
    expect(titles(a, a.folder('T').id)).toEqual(['c', 'tên mới']);
    expect(b.tree()).toEqual(a.tree());
  });
  it('cùng đổi tên: lần sửa sau thắng, dù máy đó đồng bộ trước', async () => {
    const [a, b] = await pair();
    clock += 1000;
    a.marks.update(a.find('a').id, { title: 'cũ hơn' });
    clock += 1000;
    b.marks.update(b.find('a').id, { title: 'mới hơn' });
    await settle(b, a);
    expect(titles(a)[0]).toBe('mới hơn');
    expect(b.tree()).toEqual(a.tree());
  });
  it('xóa được truyền sang máy kia, kể cả thư mục; máy chủ không giữ lại địa chỉ', async () => {
    const [a, b] = await pair();
    a.marks.delete(a.folder('T'));
    a.marks.delete(a.find('a'));
    await settle(a, b);
    expect(titles(b)).toEqual(['b']);
    const gone = [...account.rows.values()].filter((r) => r['deleted']);
    expect(gone).toHaveLength(3);
    expect(gone.map((r) => r['url']).join('')).toBe('');
  });
  it('một máy xóa, máy kia sửa: mục đã sửa còn lại', async () => {
    for (const first of [0, 1]) {
      const [a, b] = await pair();
      a.marks.delete(a.find('a'));
      b.marks.update(b.find('a').id, { title: 'đã sửa' });
      await settle(...(first ? [b, a] : [a, b]));
      expect(titles(a)).toContain('đã sửa');
      expect(b.tree()).toEqual(a.tree());
      for (const m of machines.splice(0)) { m.data.close(); rmSync(m.data.path); }
      account = new FakeAccount();
    }
  });
  it('xóa thư mục trong khi máy kia thêm vào đó: thư mục được dựng lại, không mất mục mới', async () => {
    for (const first of [0, 1]) {
      const [a, b] = await pair();
      a.marks.delete(a.folder('T'));
      b.add('mới', b.folder('T').id);
      await settle(...(first ? [b, a] : [a, b]));
      expect(titles(a, a.folder('T').id)).toEqual(['mới']);
      expect(b.tree()).toEqual(a.tree());
      for (const m of machines.splice(0)) { m.data.close(); rmSync(m.data.path); }
      account = new FakeAccount();
    }
  });
  it('hai thư mục bị chuyển vào nhau: không có vòng lặp, không mất gì', async () => {
    const [a, b] = await pair();
    a.marks.createFolder({ title: 'S' });
    await settle(a, b);
    a.marks.move(a.folder('T'), a.folder('S').id);
    b.marks.move(b.folder('S'), b.folder('T').id);
    await settle(a, b);
    expect(b.tree()).toEqual(a.tree());
    expect(a.find('c')).toBeDefined();
    expect(a.folder('S')).toBeDefined();
  });
  it('sắp xếp lại được truyền đi, mục máy kia vừa thêm vẫn còn', async () => {
    const [a, b] = await pair();
    a.marks.move(a.folder('T'), a.bar, 0);
    b.add('x', b.bar, 1);
    await settle(a, b);
    expect(titles(a)).toEqual(['T', 'a', 'x', 'b']);
    expect(b.tree()).toEqual(a.tree());
  });
  it('mất mạng sau khi máy chủ đã ghi: gửi lại không tạo bản trùng', async () => {
    const [a, b] = [new Machine('a'), new Machine('b')];
    a.add('a');
    const real = serverOf(account);
    await expect(a.sync({ ...real, push: async (i) => { await real.push(i); throw new Error('mất mạng'); } })).rejects.toThrow('mất mạng');
    await settle(a, b);
    expect(titles(b)).toEqual(['a']);
    expect(account.rows.size).toBe(1);
  });
  it('nhiều lần không gửi được: mọi thay đổi vẫn chờ, có mạng lại thì đi hết', async () => {
    const [a, b] = await pair();
    const down: SyncServer = { ...serverOf(account), push: async () => { throw new Error('mất mạng'); } };
    a.marks.update(a.find('a').id, { title: 'đổi khi mất mạng', url: 'https://doi.vn/' });
    a.marks.delete(a.find('c'));
    a.marks.move(a.find('b'), a.other);
    a.add('d');
    const expected = a.tree();
    for (let i = 0; i < 3; i++) await expect(a.sync(down)).rejects.toThrow('mất mạng');
    expect(a.tree()).toEqual(expected);
    await settle(a, b);
    expect(a.tree()).toEqual(expected);
    expect(b.tree()).toEqual(expected);
  });
  it('máy kia ghi xen vào giữa lúc lấy về và gửi lên: gộp lại rồi gửi tiếp', async () => {
    const [a, b] = await pair();
    a.marks.update(a.find('a').id, { title: 'tên từ a' });
    b.marks.move(b.find('a'), b.other);
    const real = serverOf(account);
    let first = true;
    await a.sync({ ...real, push: async (items) => { if (first) { first = false; await b.sync(); } return real.push(items); } });
    await b.sync();
    expect(titles(b, b.other)).toEqual(['tên từ a']);
    expect(b.tree()).toEqual(a.tree());
  });
  it('biểu tượng đi kèm, nhưng mỗi máy giữ biểu tượng riêng đã có', async () => {
    const [a, b] = await pair();
    const icon = (n: number) => `data:image/png;base64,${n}`;
    a.marks.update(a.find('a').id, { faviconUrl: icon(1) });
    await settle(a, b);
    expect(b.find('a').faviconUrl).toBe(icon(1));
    b.marks.update(b.find('a').id, { faviconUrl: icon(2) });
    const { seq } = account;
    await settle(a, b);
    expect([a.find('a').faviconUrl, account.seq]).toEqual([icon(1), seq]);
  });
  it('đổi tài khoản thì không kéo theo việc xóa hay mã của tài khoản cũ', async () => {
    const [a] = await pair();
    a.marks.delete(a.find('a'));
    account = new FakeAccount();
    a.store.sync.link('máy chủ#người khác');
    await a.sync();
    expect(titles(a)).toEqual(['b', 'T']);
    expect([...account.rows.values()].every((r) => !r['deleted'])).toBe(true);
  });
  it('hồ sơ khác trên cùng máy không bị ảnh hưởng; xóa hồ sơ xóa cả sổ ghi nhớ', async () => {
    const [a] = await pair();
    const { id } = a.data.profiles.create({ name: 'Khác' });
    a.data.forProfile(id).bookmarks.add({ url: 'https://rieng.vn' });
    await a.sync();
    expect([...account.rows.values()].some((r) => String(r['url']).includes('rieng'))).toBe(false);
    a.data.forProfile(id).sync.link('x');
    a.data.deleteProfile(id);
  });
  it('2.000 dấu trang trong nhiều lượt gửi, máy chủ chỉ trả 70 mục mỗi trang', async () => {
    const [a, b] = [new Machine('a'), new Machine('b')];
    for (let f = 0; f < 20; f++) {
      const { id } = a.marks.createFolder({ title: `Thư mục ${f}` });
      for (let i = 0; i < 100; i++) a.add(`trang-${f}-${i}`, id);
    }
    await a.sync();
    await b.sync(serverOf(account, 70));
    expect(b.tree()).toEqual(a.tree());
    expect(account.rows.size).toBe(2020);
  });
});

describe('ba máy sửa ngẫu nhiên', () => {
  it('luôn về cùng một cây, và không mất mục nào mà không ai xóa', async () => {
    for (let round = 1; round <= 25; round++) {
      let seed = round * 7919;
      const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
      const list = ['a', 'b', 'c'].map((n) => new Machine(`${round}${n}`));
      const added = new Set<string>();
      const touched = new Set<string>();
      let next = 0;
      for (let step = 0; step < 120; step++) {
        clock += random(50);
        const m = list[random(3)]!;
        const nodes: { type: 'folder' | 'bookmark'; id: number; title: string; url?: string }[] = [];
        const walk = (t: BookmarkTree) => { for (const c of t.children) { nodes.push(c); if (c.type === 'folder') walk(c); } };
        m.marks.tree().forEach(walk);
        const folders = [m.bar, m.other, ...nodes.filter((n) => n.type === 'folder').map((n) => n.id)];
        const folder = folders[random(folders.length)]!;
        const node = nodes[random(Math.max(1, nodes.length))];
        const op = random(10);
        if (op < 3) { const t = `n${next++}`; m.add(t, folder, random(3)); added.add(`https://${t}.vn/`); }
        else if (op === 3) m.marks.createFolder({ title: `f${next++}`, parentId: folder });
        else if (op === 4 && node) { if (node.type === 'folder') m.marks.renameFolder(node.id, `f${next++}`); else m.marks.update(node.id, { title: `n${next++}` }); }
        else if (op === 5 && node) { try { m.marks.move(node, folder, random(4)); } catch { /* vào chính nó */ } }
        else if (op === 6 && node && random(2)) {
          const drop = (n: typeof node): void => { if (n.type === 'bookmark') touched.add(n.url!); else for (const c of m.marks.children(n.id)) drop(c as typeof node); };
          drop(node);
          m.marks.delete(node);
        } else if (op === 7) await m.sync(serverOf(account)).catch(() => undefined);
        else if (op === 8) await Promise.all(list.map((x) => x.sync()));
        else if (op === 9) { const real = serverOf(account); await m.sync({ ...real, push: async (i) => { await real.push(i); throw new Error('mất mạng'); } }).catch(() => undefined); }
      }
      await settle(...list);
      const [a, b, c] = list as [Machine, Machine, Machine];
      expect(b.tree(), `vòng ${round}`).toEqual(a.tree());
      expect(c.tree(), `vòng ${round}`).toEqual(a.tree());
      const { seq } = account;
      await settle(...list);
      expect(account.seq, `vòng ${round} phải đứng yên`).toBe(seq);
      const present = new Set(JSON.stringify(a.tree()).match(/https:[^"]+/g));
      for (const url of added) if (!touched.has(url)) expect(present.has(url), `vòng ${round} mất ${url}`).toBe(true);
      for (const m of machines.splice(0)) m.data.close();
      account = new FakeAccount();
    }
    // 25 vòng ngẫu nhiên mất khoảng 3 giây trên Linux, nhưng quá 5 giây mặc định trên máy Windows của GitHub.
  }, 60_000);
});

describe('máy chủ', () => {
  it('tiêu đề có ký tự hỏng được làm sạch trước khi gửi', async () => {
    let sent = '';
    const client = new SupabaseClient({ url: 'https://ten.supabase.co', key: 'k' }, async (_url, { body }) => { sent = body!; return new Response('{"seq":1,"conflicts":[]}'); });
    await client.bookmarks(async () => 't').push([{
      id: 'x', kind: 'bookmark', parent: 'bar', title: 'a\0b\ud83d', url: 'https://a.vn/', icon: null, rank: 'U', createdAt: 1, editedAt: 1, deleted: false, seq: 0
    }]);
    expect((JSON.parse(sent) as { items: { title: string }[] }).items[0]!.title).toBe('ab\ufffd');
  });
  const jwt = (role: string) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.chuky`.replace('chuky', 'abc');
  it('bật xác nhận email: email đã có chủ thì báo ngay, không bắt chờ một mã không bao giờ tới', async () => {
    const reply = (identities: object[]) => new SupabaseClient({ url: 'https://ten.supabase.co', key: 'k' }, async () => Response.json({ id: 'x', identities }));
    await expect(reply([]).signUp('a@b.vn', '12345678')).rejects.toThrow('đã có tài khoản');
    expect(await reply([{ provider: 'email' }]).signUp('a@b.vn', '12345678')).toBeNull();
  });
  it('nhận khóa công khai, từ chối khóa bí mật và địa chỉ không mã hóa', () => {
    expect(parseServer(' https://ten.supabase.co/ ', 'sb_publishable_abcdefghijk')).toEqual({ url: 'https://ten.supabase.co', key: 'sb_publishable_abcdefghijk' });
    expect(parseServer('https://ten.supabase.co', jwt('anon')).key).toBe(jwt('anon'));
    expect(() => parseServer('https://ten.supabase.co', 'sb_secret_abcdefghijk')).toThrow('khóa bí mật');
    expect(() => parseServer('https://ten.supabase.co', jwt('service_role'))).toThrow('khóa bí mật');
    expect(() => parseServer('http://ten.supabase.co', 'sb_publishable_abcdefghijk')).toThrow('https://');
    expect(() => parseServer('ten', 'x')).toThrow('không hợp lệ');
  });
});
