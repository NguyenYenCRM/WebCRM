import { describe, expect, it } from 'vitest';
import { declaredLanguage, detectLanguage } from '../../electron/main/translate/detect';
import { knownLabel, polish } from '../../electron/main/translate/polish';
import { parseRegistry } from '../../electron/main/translate/registry';
import { parsePreference } from '../../shared/settings';
import { isSignInPage, pairsFor } from '../../shared/translate';

const hash = 'a'.repeat(64);
const build = (status: string | null, name: string, extra = {}) => ({
  releaseStatus: status, files: { model: { path: `models/ja-en/${name}/model.bin.gz`, uncompressedHash: hash }, lexicalShortlist: { path: `models/ja-en/${name}/lex.bin.gz` }, vocab: { path: `models/ja-en/${name}/vocab.spm.gz` }, ...extra }
});

describe('danh sách bộ dịch', () => {
  it('chọn bản phát hành cho máy tính, bỏ bản thử', () => {
    const list = parseRegistry({ models: { 'ja-en': [build(null, 'thu'), build('Release Android', 'dt'), build('Release Desktop', 'mt')], 'hr-en': [build('Nightly', 'dem')] } });
    expect(list['ja-en']?.model).toBe('models/ja-en/mt/model.bin.gz');
    expect(list['hr-en']).toBeUndefined();
  });
  it('nhận hai từ vựng riêng, từ chối đường dẫn lạ', () => {
    const two = build('Release', 'hai', { vocab: undefined, srcVocab: { path: 'models/a/s.gz' }, trgVocab: { path: 'models/a/t.gz' } });
    expect(parseRegistry({ models: { 'zh-en': [two] } })['zh-en']?.vocabs).toEqual(['models/a/s.gz', 'models/a/t.gz']);
    for (const path of ['../x', 'https://la.vn/x', 'models/../../x']) expect(parseRegistry({ models: { 'zh-en': [build('Release', 'x', { vocab: { path } })] } })).toEqual({});
    expect(parseRegistry(null)).toEqual({});
  });
  it('đi qua tiếng Anh khi cần', () => {
    expect(pairsFor('en', 'vi')).toEqual(['en-vi']);
    expect(pairsFor('fr', 'vi')).toEqual(['fr-en', 'en-vi']);
    expect(pairsFor('vi', 'en')).toEqual(['vi-en']);
  });
});

describe('nhận ra ngôn ngữ', () => {
  const say = (text: string) => `${text} `.repeat(4);
  it('tin chữ trên trang hơn lời khai', () => {
    expect(detectLanguage('en', say('Thành phố vừa mở cửa thư viện mới cho người dân'))).toBe('vi');
    expect(detectLanguage('vi', say('The city has opened a new library for everyone'))).toBe('en');
    expect(detectLanguage('', say('Il Papa ha incontrato i giovani in piazza San Pietro'))).toBe('it');
  });
  it('tiếng Trung giản thể và phồn thể, tiếng Nhật, tiếng Hàn', () => {
    expect(detectLanguage('', say('中国政府宣布了新的经济措施，专家们对这个计划表示欢迎'))).toBe('zh');
    expect(detectLanguage('', say('臺灣政府宣布了新的經濟措施，專家們對這個計畫表示歡迎'))).toBe('zh_hant');
    expect(detectLanguage('', say('日本政府は新しい経済対策を発表しました'))).toBe('ja');
    expect(detectLanguage('ja', `${say('This website uses cookies to improve your experience')}${say('教皇、ポーランドで開催の青年大会に励まし')}`)).toBe('ja');
    expect(detectLanguage('', say('정부는 새로운 경제 대책을 발표했다'))).toBe('ko');
  });
  it('trang quá ít chữ thì theo lời khai, không có chữ thì thôi', () => {
    expect(detectLanguage('fr-CA', 'Bienvenue à tous')).toBe('fr');
    expect(detectLanguage('en', '123')).toBeNull();
    expect(declaredLanguage('zh-Hant-TW')).toBe('zh_hant');
    expect(declaredLanguage('sr-Latn')).toBe('hbs');
    expect(declaredLanguage('xx')).toBeNull();
  });
});

describe('chỉnh bản dịch', () => {
  it('trả lại dấu cách cạnh đoạn mã và chữ hoa đầu câu', () => {
    expect(polish('Run <img id="0"> before you start', 'chạy<img id="0">trước khi')).toBe('Chạy <img id="0"> trước khi');
    expect(polish('See <img id="0">.', 'Xem <img id="0">.')).toBe('Xem <img id="0">.');
    expect(polish('<b id="0">Borrow</b> it', '<b id="0">mượn</b> nó')).toBe('<b id="0">Mượn</b> nó');
  });
  it('chữ trên nút', () => {
    expect(knownLabel(' Home ', 'en', 'vi')).toBe('Trang chủ');
    expect(knownLabel('Home', 'en', 'fr')).toBeNull();
    expect(knownLabel('constructor', 'en', 'vi')).toBeNull();
  });
});

it('cài đặt chỉ nhận mã ngôn ngữ có thật', () => {
  expect(parsePreference('translate.always', 'en,xx,fr,en')).toBe('en,fr');
  expect(parsePreference('translate.always', 5)).toBeUndefined();
  expect(parsePreference('translate.target', 'xx')).toBeUndefined();
});

it('nhận ra trang đăng nhập theo đúng tên miền', () => {
  expect(isSignInPage('https://accounts.google.com/v3/signin/rejected?continue=x')).toBe(true);
  expect(isSignInPage('https://accounts.google.com')).toBe(true);
  for (const url of ['https://www.google.com/', 'https://accounts.google.com.la.vn/', 'https://la.vn/accounts.google.com', '']) expect(isSignInPage(url)).toBe(false);
});
