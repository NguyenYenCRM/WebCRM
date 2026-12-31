import type { MouseEvent, ReactNode } from 'react';
import type { SiteLink } from '../../../shared/settings';

export function SiteIcon({ icon, title, className = 'size-6' }: { icon: string | null; title: string; className?: string }) {
  if (icon) return <img src={icon} alt="" className={`${className} shrink-0 object-contain`} draggable={false} />;
  return (
    <span aria-hidden className={`${className} grid shrink-0 place-items-center rounded-md bg-blue-700 text-xs font-semibold text-white uppercase`}>
      {[...title.replace(/^www\./, '')][0] ?? '?'}
    </span>
  );
}

export function openSite(url: string) {
  return {
    onClick: (e: MouseEvent) => void window.webcrm.navigate(url, e.ctrlKey || e.metaKey),
    onAuxClick: (e: MouseEvent) => {
      if (e.button === 1) void window.webcrm.navigate(url, true);
    }
  };
}

/** Ô vuông có biểu tượng và tên. `children` là các nút nhỏ hiện khi rê chuột. */
export function SiteTile({ site, children }: { site: SiteLink; children?: ReactNode }) {
  return (
    <div className="group relative w-24">
      <button type="button" title={`${site.title}\n${site.url}`} {...openSite(site.url)} className="flex w-full flex-col items-center gap-2 rounded-xl p-2 hover:bg-slate-500/15">
        <span className="glass grid size-12 place-items-center rounded-full border border-white/60 shadow-sm dark:border-white/10"><SiteIcon icon={site.icon} title={site.title} /></span>
        <span className="w-full truncate text-center text-xs">{site.title}</span>
      </button>
      {children}
    </div>
  );
}
