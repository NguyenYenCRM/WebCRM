import { ADBLOCK_CHANNELS as C } from '../../../shared/adblock';
import { belongsTo, parseSites, siteOf } from '../../../shared/safety';
import type { AdLists } from '../adblock/ad-lists';
import type { Handle } from './library';
import { asBoolean } from './validate';

export function registerAdBlockIpc(handle: Handle, ads: AdLists): void {
  handle(C.count, (c) => {
    const tab = c.tabs.activeTab;
    return tab && !tab.destroyed && c.hasWebsite ? c.profile.adblock.count(tab.contents, tab.pageStartedAt) : null;
  });
  handle(C.setSite, async (c, on) => {
    const site = c.hasWebsite ? siteOf(c.tabs.activeTab?.currentUrl ?? '') : '';
    if (!site) return;
    const { prefs, adblock } = c.profile;
    // Bật lại cho trang con thì bỏ cả trang mẹ đang được miễn.
    const others = parseSites(prefs.get('ads.allowed')).filter((s) => !belongsTo(site, s));
    c.setPreference('ads.allowed', (asBoolean(on) ? others : [...others, site]).join('\n'));
    await adblock.apply(prefs.all());
    c.command('reload');
  });
  handle(C.info, (c) => ({ version: ads.filters?.version ?? null, problem: c.profile.adblock.problem }));
}
