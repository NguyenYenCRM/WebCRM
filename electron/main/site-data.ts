import type { Session } from 'electron';
import { getDomain } from 'tldts';
import type { SiteData } from '../../shared/settings';

const hostOf = (domain: string | undefined): string => (domain ?? '').replace(/^\./, '');
const siteOf = (host: string): string => getDomain(host) ?? host;

/** Website đang giữ cookie trong hồ sơ, gộp theo tên miền chính. */
export async function listSites(session: Session): Promise<SiteData[]> {
  const counts = new Map<string, number>();
  for (const { domain } of await session.cookies.get({})) {
    const site = siteOf(hostOf(domain));
    counts.set(site, (counts.get(site) ?? 0) + 1);
  }
  return [...counts].map(([site, cookies]) => ({ site, cookies })).sort((a, b) => a.site.localeCompare(b.site));
}

/** Xóa cookie và mọi dữ liệu lưu trên máy của một website, gồm các tên miền con đã đặt cookie. */
export async function removeSite(session: Session, site: string): Promise<void> {
  const mine = (await session.cookies.get({})).filter((c) => siteOf(hostOf(c.domain)) === site);
  const hosts = new Set([site, `www.${site}`, ...mine.map((c) => hostOf(c.domain))]);
  const origins = [...hosts].flatMap((h) => [`https://${h}`, `http://${h}`]).filter((o) => URL.canParse(o));
  await session.clearData({ origins });
  for (const { domain, path, name, secure } of mine) {
    await session.cookies.remove(`http${secure ? 's' : ''}://${hostOf(domain)}${path ?? '/'}`, name);
  }
}
