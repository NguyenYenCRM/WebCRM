import type { MouseEvent } from 'react';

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
