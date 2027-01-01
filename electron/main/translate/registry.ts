/** Đọc danh sách bộ dịch mà Mozilla công bố cho Firefox. Không phụ thuộc Electron để kiểm thử được. */

export const MODELS_HOME = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/';
export const REGISTRY_URL = `${MODELS_HOME}db/models.json`;

export interface ModelEntry {
  model: string;
  shortlist: string;
  vocabs: string[];
  /** SHA-256 của file mô hình sau khi giải nén. */
  sha256: string;
}
export type Registry = Record<string, ModelEntry>;

/** Theo thứ tự ưu tiên; các mức khác là bản Mozilla chưa phát hành. */
const STATUSES = ['Release', 'Release Desktop', 'Release Android'];
const PATH = /^models\/[\w-]+(?:\/[\w.-]+)+$/;

const record = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {});
const pathOf = (value: unknown): string | null => {
  const path = record(value)['path'];
  return typeof path === 'string' && PATH.test(path) && !path.includes('..') ? path : null;
};

export function parseRegistry(value: unknown): Registry {
  const result: Registry = {};
  for (const [pair, builds] of Object.entries(record(record(value)['models']))) {
    if (!/^\w{2,8}-\w{2,8}$/.test(pair) || !Array.isArray(builds)) continue;
    const ranked = builds.map(record).filter((b) => STATUSES.includes(b['releaseStatus'] as string))
      .sort((a, b) => STATUSES.indexOf(a['releaseStatus'] as string) - STATUSES.indexOf(b['releaseStatus'] as string));
    for (const build of ranked) {
      const files = record(build['files']);
      const model = pathOf(files['model']);
      const shortlist = pathOf(files['lexicalShortlist']);
      const vocabs = (files['vocab'] ? [files['vocab']] : [files['srcVocab'], files['trgVocab']]).map(pathOf);
      const sha256 = record(files['model'])['uncompressedHash'];
      if (!model || !shortlist || vocabs.includes(null) || typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) continue;
      result[pair] = { model, shortlist, vocabs: vocabs as string[], sha256 };
      break;
    }
  }
  return result;
}
