import { BookOpen, Briefcase, Church, GraduationCap, Heart, House, Leaf, Music, Star, User, type LucideIcon } from 'lucide-react';
import type { Avatar as AvatarKey } from '../../../shared/privacy';

export const AVATAR_STYLES: Record<AvatarKey, { icon: LucideIcon; color: string; label: string }> = {
  user: { icon: User, color: 'bg-blue-700', label: 'Người dùng' },
  briefcase: { icon: Briefcase, color: 'bg-slate-600', label: 'Cặp công việc' },
  graduation: { icon: GraduationCap, color: 'bg-teal-700', label: 'Mũ tốt nghiệp' },
  home: { icon: House, color: 'bg-orange-700', label: 'Ngôi nhà' },
  church: { icon: Church, color: 'bg-indigo-700', label: 'Nhà thờ' },
  book: { icon: BookOpen, color: 'bg-amber-800', label: 'Quyển sách' },
  music: { icon: Music, color: 'bg-fuchsia-700', label: 'Nốt nhạc' },
  heart: { icon: Heart, color: 'bg-rose-700', label: 'Trái tim' },
  leaf: { icon: Leaf, color: 'bg-green-700', label: 'Chiếc lá' },
  star: { icon: Star, color: 'bg-yellow-700', label: 'Ngôi sao' }
};

export function Avatar({ avatar, size = 'size-6' }: { avatar: AvatarKey; size?: string }) {
  const { icon: Icon, color } = AVATAR_STYLES[avatar];
  return (
    <span className={`grid ${size} shrink-0 place-items-center rounded-full text-white ${color}`}>
      <Icon className="size-[58%]" aria-hidden />
    </span>
  );
}
