/**
 * Gộp các danh sách công khai thành resources/blocklist.bin, file mà bản máy tính, Android và iPhone cùng đọc.
 * Dùng: node scripts/build-blocklist.mjs [thư mục ghi]     GitHub chạy mỗi ngày, xem .github/workflows/blocklist.yml.
 *
 * Trong file không có tên trang nào, chỉ có 6 byte đầu của SHA-256 mỗi tên miền, xếp tăng dần để tra bằng tìm nhị phân:
 *   "WCB1" | độ dài phần mô tả (uint32, big-endian) | mô tả JSON | danger | adult | gambling
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'tldts';

const out = process.argv[2] ?? new URL('../resources', import.meta.url).pathname;
const HOSTS_VN = 'https://raw.githubusercontent.com/bigdargon/hostsVN/master/extensions'; // MIT
const STEVEN_BLACK = 'https://raw.githubusercontent.com/StevenBlack/hosts/master/alternates'; // MIT
const DESTROYLIST = 'https://raw.githubusercontent.com/phishdestroy/destroylist/main/list.txt'; // MIT
const BLOCK_LIST_PROJECT = 'https://raw.githubusercontent.com/blocklistproject/Lists/master/alt-version'; // Unlicense
/** Một triệu tên miền được hỏi nhiều nhất, để nhận ra trang phổ biến bị liệt kê nhầm. */
const POPULAR = 'https://s3-us-west-1.amazonaws.com/umbrella-static/top-1m.csv.zip';

/** Dịch vụ lớn có lẫn một phần nội dung người lớn, hoặc bị liệt kê nhầm vì tên giống. */
const NEVER = new Set(`b-cdn.net fc2.com blog.fc2.com kinopoisk.ru yandex.by yandex.ru my.mail.ru mail.ru m.vk.com vk.com chomikuj.pl booth.pm imgbox.com pixhost.to
  joi.com mangago.me rarbg.to zproxy.org popcash.net video-preview.s3.yandex.net thumblogger.com canalblog.com pbteen.com pogo.com vn.app cricketweb.net deadspin.com
  bet.com hibbet.com sportradar.com sportingnews.com 365scores.com oddschecker.com postcodeloterij.nl gambling.com
  ekstrabladet.dk opentor.org 1337x.to imageban.ru fastpic.ru radikal.ru itzmx.com extreme-dm.com shopbetseys.com`.split(/\s+/));

/** Đuôi tên miền dành riêng cho nội dung này. */
const ENDINGS = { danger: [], adult: ['xxx', 'porn', 'adult', 'sex'], gambling: ['casino', 'bet', 'poker'] };
/** Tên trang chứa các chữ này thì chặn dù chưa có trong danh sách, vì loại trang này đổi địa chỉ liên tục. */
const WORDS = {
  adult: ['porn', 'xnxx', 'xvideos', 'xhamster', 'hentai', 'phimsex', 'truyensex', 'sexviet', 'phim18', 'phimnguoilon', 'vlxx', 'heovl', 'javhd', 'redtube', 'chaturbate', 'stripchat'],
  gambling: ['nhacai', 'taixiu', 'danhbai', 'cacuoc', 'xocdia', 'lodeonline']
};
/** Thị trấn Pornic, Pornichet ở Pháp, và các trang giúp người muốn bỏ. */
const EXCEPT = ['pornic', 'antiporn', 'stopporn', 'quitporn', 'nofap'];

const ADULT_NAME = /(?<!es|us|middle|wes|un)sex(?!ton)|porn|xxx|nude|naked|erot|milf|fuck|escort|hentai|camgirl|boob|pussy|fetish|bdsm|incest|xvideo|xnxx|hamster|cumshot|blowjob|shemale|whore|onlyfans/;
const GAMBLING_NAME = /casino|poker|slot|roulette|baccarat|blackjack|jackpot|bet(?!a|t[ey]r)|gambl|lotto|888|777|nhacai|win\d{2}|\d{2}win/;

async function download(url) {
  for (let turn = 1; ; turn++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (!response.ok) throw new Error(`mã ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (turn === 3) throw new Error(`Không tải được ${url}: ${error.message}`);
    }
  }
}

/** Đọc cả dạng hosts ("0.0.0.0 ten.com") lẫn dạng mỗi dòng một tên. Danh sách ngắn bất thường là dấu hiệu nguồn bị hỏng. */
async function list(url, least) {
  const names = new Set();
  for (const line of (await download(url)).toString('utf8').split(/\r?\n/)) {
    const name = line.replace(/[#!].*/, '').trim().split(/\s+/).at(-1).toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
    if (/^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/.test(name) && !/^[\d.]+$/.test(name)) names.add(name);
  }
  if (names.size < least) throw new Error(`${url} chỉ còn ${names.size} tên, bình thường phải trên ${least}.`);
  return names;
}

async function popular() {
  const folder = mkdtempSync(join(tmpdir(), 'webcrm-pho-bien-'));
  try {
    writeFileSync(join(folder, 'top.zip'), await download(POPULAR));
    const names = execFileSync('unzip', ['-p', join(folder, 'top.zip')], { encoding: 'utf8', maxBuffer: 1e8 }).split(/\r?\n/).map((l) => l.split(',')[1]).filter(Boolean);
    if (names.length < 500_000) throw new Error('Danh sách trang phổ biến bị thiếu.');
    return new Set(names);
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

const [phishing, threat, adultVn, adult, adultMore, gamblingVn, gambling, gamblingMore, known] = await Promise.all([
  list(DESTROYLIST, 100_000), list(`${HOSTS_VN}/threat/hosts`, 2000),
  list(`${HOSTS_VN}/adult/hosts-VN`, 800), list(`${STEVEN_BLACK}/porn-only/hosts`, 40_000), list(`${BLOCK_LIST_PROJECT}/porn-nl.txt`, 300_000),
  list(`${HOSTS_VN}/gambling/hosts-VN`, 1500), list(`${STEVEN_BLACK}/gambling-only/hosts`, 3000), list(`${BLOCK_LIST_PROJECT}/gambling-nl.txt`, 100_000),
  popular()
]);

const union = (...sets) => new Set(sets.flatMap((s) => [...s]));
const only = (set, keep) => new Set([...set].filter(keep));
const chosen = {
  // Trang ai cũng dùng mà bị liệt kê thường là dịch vụ bị kẻ xấu lợi dụng, không phải trang xấu.
  danger: only(union(phishing, threat), (n) => !known.has(n)),
  // Danh sách lớn này lẫn nhiều trang thường, nên chỉ nhận tên nói rõ nội dung.
  adult: union(adultVn, adult, only(adultMore, (n) => ADULT_NAME.test(n))),
  gambling: union(gamblingVn, gambling, only(gamblingMore, (n) => GAMBLING_NAME.test(n)))
};

/** Chặn cả trang con của mỗi tên, nên tên chung của nhiều trang (blogspot.com, github.io) không được vào danh sách. */
const shared = (name) => {
  const { publicSuffix } = parse(name, { allowPrivateDomains: true });
  return publicSuffix === name;
};
const hash = (name) => createHash('sha256').update(name).digest().subarray(0, 6);

function section(category) {
  const names = chosen[category];
  const covered = (name) => {
    const labels = name.split('.');
    return labels.slice(1).some((_, i) => names.has(labels.slice(i + 1).join('.')) && !shared(labels.slice(i + 1).join('.')) && !NEVER.has(labels.slice(i + 1).join('.')));
  };
  const kept = [...names].filter((n) => !NEVER.has(n) && !shared(n) && !ENDINGS[category].includes(n.split('.').at(-1)) && !covered(n));
  if (process.env.LIST_NAMES) writeFileSync(join(process.env.LIST_NAMES, `${category}.txt`), kept.join('\n'));
  const hashes = [...kept, ...ENDINGS[category]].map(hash).sort(Buffer.compare);
  return Buffer.concat(hashes.filter((h, i) => i === 0 || !h.equals(hashes[i - 1])));
}

const sections = Object.fromEntries(Object.keys(chosen).map((c) => [c, section(c)]));
const version = new Date().toISOString().slice(0, 16);
const about = Buffer.from(JSON.stringify({ version, counts: Object.fromEntries(Object.entries(sections).map(([c, s]) => [c, s.length / 6])), words: WORDS, except: EXCEPT }));
const size = Buffer.alloc(4);
size.writeUInt32BE(about.length);
const file = Buffer.concat([Buffer.from('WCB1'), size, about, ...Object.values(sections)]);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'blocklist.bin'), file);
writeFileSync(join(out, 'blocklist-version.txt'), version);
console.log(about.toString(), `${(file.length / 1e6).toFixed(1)} MB`);
