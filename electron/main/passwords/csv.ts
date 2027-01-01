/** Đọc và ghi file mật khẩu CSV mà Edge, Chrome, Firefox, Safari, Bitwarden cùng dùng. */

export interface CsvEntry { url: string; username: string; password: string }

const COLUMNS = {
  url: ['url', 'login_uri', 'website', 'web site'],
  username: ['username', 'login_username', 'user name', 'login'],
  password: ['password', 'login_password']
} as const;

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endRow = (): void => {
    row.push(cell);
    if (row.some((c) => c !== '')) rows.push(row);
    row = [];
    cell = '';
  };
  const source = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (source[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === ',') { row.push(cell); cell = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i++;
      endRow();
    } else cell += char;
  }
  endRow();
  return rows;
}

/** null khi file không phải danh sách mật khẩu. */
export function readPasswords(text: string): CsvEntry[] | null {
  const [header = [], ...rows] = parseCsv(text);
  const names = header.map((h) => h.trim().toLowerCase());
  const at = (wanted: readonly string[]): number => names.findIndex((n) => wanted.includes(n));
  const [url, username, password] = [at(COLUMNS.url), at(COLUMNS.username), at(COLUMNS.password)];
  if (url < 0 || username < 0 || password < 0) return null;
  return rows.map((r) => ({ url: r[url] ?? '', username: r[username] ?? '', password: r[password] ?? '' }));
}

const quote = (value: string): string => (/[",\r\n]|^\s|\s$/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

export function writePasswords(entries: CsvEntry[]): string {
  const rows = entries.map(({ url, username, password }) => [URL.canParse(url) ? new URL(url).host : url, url, username, password]);
  return [['name', 'url', 'username', 'password'], ...rows].map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n';
}
