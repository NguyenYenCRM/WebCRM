import { AppWindow, Bell, Camera, Clipboard, MapPin, Mic, Piano, type LucideIcon } from 'lucide-react';
import type { Decision, SitePermission } from '../../../shared/privacy';

export const PERMISSIONS: Record<SitePermission, { icon: LucideIcon; label: string; request: string }> = {
  camera: { icon: Camera, label: 'Camera', request: 'dùng camera' },
  microphone: { icon: Mic, label: 'Micrô', request: 'dùng micrô' },
  geolocation: { icon: MapPin, label: 'Vị trí', request: 'biết vị trí của bạn' },
  notifications: { icon: Bell, label: 'Thông báo', request: 'gửi thông báo' },
  popups: { icon: AppWindow, label: 'Cửa sổ bật lên', request: 'mở cửa sổ bật lên' },
  'clipboard-read': { icon: Clipboard, label: 'Đọc bộ nhớ tạm', request: 'đọc nội dung bạn đã sao chép' },
  midi: { icon: Piano, label: 'Thiết bị MIDI', request: 'dùng thiết bị MIDI' }
};
export const DECISION_LABELS: Record<Decision, string> = { ask: 'Hỏi', allow: 'Cho phép', deny: 'Chặn' };
