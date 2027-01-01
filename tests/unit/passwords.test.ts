import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebCrmData } from '../../electron/database';
import { parseCsv, readPasswords, writePasswords } from '../../electron/main/passwords/csv';
import { generatePassword, isSecure, isWeak, match, siteOf } from '../../electron/main/passwords/rules';

describe('trang nào được nhận mật khẩu', () => {
  it('chỉ đúng địa chỉ mới được tự điền, cùng tên miền chính thì phải chọn', () => {
    expect(match('https://a.vn', 'https://a.vn')).toBe('exact');
    expect(match('https://www.a.com.vn', 'https://login.a.com.vn')).toBe('related');
    expect(match('http://a.vn', 'https://a.vn')).toBe('related');
  });
  it('không đưa mật khẩu cho trang giả, trang http hay trang chung nhà cung cấp', () => {
    expect(match('https://a.vn', 'http://a.vn')).toBeNull();
    expect(match('https://paypal.com', 'https://paypal.com.evil.com')).toBeNull();
    expect(match('https://toi.github.io', 'https://ke-xau.github.io')).toBeNull();
    expect(match('https://a.com.vn', 'https://b.com.vn')).toBeNull();
    expect(match('https://127.0.0.1:1', 'https://127.0.0.1:2')).toBeNull();
  });
  it('trang mã hóa hoặc trên chính máy mới được tự điền', () => {
    expect(['https://a.vn', 'http://localhost:3', 'http://127.0.0.1'].map(isSecure)).toEqual([true, true, true]);
    expect(['http://a.vn', 'http://127.0.0.1.evil.com', 'http://192.168.1.1'].map(isSecure)).toEqual([false, false, false]);
  });
  it('gom theo tên miền chính', () => {
    expect(siteOf('https://login.vietcombank.com.vn')).toBe('vietcombank.com.vn');
    expect(siteOf('http://192.168.1.1:8080')).toBe('192.168.1.1:8080');
  });
});

describe('độ mạnh', () => {
  it('nhận ra mật khẩu yếu', () => {
    for (const weak of ['abc123', '12345678', 'matkhau123', 'Password2024', 'aaaaaaaaaaaaaaaa']) expect(isWeak(weak), weak).toBe(true);
    for (const good of ['Tr0ng-Dong-Viet', 'ngua cao co sau dai']) expect(isWeak(good), good).toBe(false);
  });
  it('mật khẩu tạo ra luôn đủ loại ký tự và không trùng', () => {
    const made = Array.from({ length: 200 }, () => generatePassword());
    expect(new Set(made).size).toBe(200);
    for (const p of made) {
      expect(p).toHaveLength(16);
      for (const kind of [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d]/]) expect(p).toMatch(kind);
    }
  });
});

describe('file CSV', () => {
  it('đọc file của Edge, Firefox, Bitwarden', () => {
    const entry = { url: 'https://a.vn/', username: 'yen', password: 'x,"y"' };
    expect(readPasswords('\uFEFFname,url,username,password,note\r\na,https://a.vn/,yen,"x,""y""",\r\n')).toEqual([entry]);
    expect(readPasswords('"url","username","password","httpRealm"\n"https://a.vn/","yen","x,""y""",""')).toEqual([entry]);
    expect(readPasswords('folder,login_uri,login_username,login_password\n,https://a.vn/,yen,"x,""y"""')).toEqual([entry]);
  });
  it('từ chối file khác; ô có xuống dòng vẫn là một ô', () => {
    expect(readPasswords('ten,tuoi\nA,3')).toBeNull();
    expect(readPasswords('')).toBeNull();
    expect(parseCsv('a,"b\nc"\n\nd,e')).toEqual([['a', 'b\nc'], ['d', 'e']]);
  });
  it('xuất rồi nhập lại thì còn nguyên', () => {
    const entries = [{ url: 'https://a.vn/', username: 'nguyễn, yên', password: ' "khó"\n,đọc ' }];
    expect(readPasswords(writePasswords(entries))).toEqual(entries);
  });
});

describe('kho mật khẩu', () => {
  let dir: string;
  let data: WebCrmData;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'webcrm-'));
    data = WebCrmData.open(join(dir, 'webcrm.db'));
  });
  afterEach(() => {
    data.close();
    rmSync(dir, { recursive: true, force: true });
  });
  it('mỗi hồ sơ một kho, không trùng tài khoản', () => {
    const mine = data.forProfile('default').passwords;
    const theirs = data.forProfile(data.profiles.create({ name: 'Khác', avatar: 'user' }).id).passwords;
    const a = mine.add({ origin: 'https://a.vn/dang-nhap', username: ' yen ', sealed: 's1' });
    expect(a).toMatchObject({ origin: 'https://a.vn', username: 'yen', usedAt: null });
    expect(() => mine.add({ origin: 'https://a.vn', username: 'yen', sealed: 's2' })).toThrow('đã được lưu');
    expect(theirs.list()).toEqual([]);
    expect(() => theirs.get(a.id)).toThrow();
    expect(() => theirs.delete(a.id)).toThrow();
    const b = mine.add({ origin: 'https://a.vn', username: 'hai', sealed: 's2' });
    expect(() => mine.update(b.id, { username: 'yen' })).toThrow('đã được lưu');
    expect(mine.update(b.id, { sealed: 's3' })).toMatchObject({ username: 'hai', sealed: 's3' });
    mine.clear();
    expect(mine.list()).toEqual([]);
  });
  it('danh sách không hỏi; địa chỉ không phải website bị từ chối', () => {
    const { passwords } = data.forProfile('default');
    passwords.setNever('https://a.vn/x', true);
    passwords.setNever('https://a.vn', true);
    expect(passwords.neverList()).toEqual(['https://a.vn']);
    passwords.setNever('https://a.vn', false);
    expect(passwords.neverList()).toEqual([]);
    expect(() => passwords.add({ origin: 'file:///etc', username: 'a', sealed: 's' })).toThrow();
  });
});
