import { Puzzle } from 'lucide-react';

export function ExtensionIcon({ icon, className }: { icon: string | null; className: string }) {
  return icon ? <img src={icon} alt="" draggable={false} className={`${className} shrink-0 object-contain`} /> : <Puzzle className={`${className} shrink-0`} aria-hidden />;
}
