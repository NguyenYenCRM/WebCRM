import { LoaderCircle, RotateCw, ShieldAlert, TriangleAlert, WifiOff } from 'lucide-react';
import type { TabError } from '../../../shared/types';
import { BlockedPanel } from './BlockedPanel';

const MESSAGES: Record<number, string> = {
  [-105]: 'Không tìm thấy địa chỉ của trang này. Hãy kiểm tra lại chính tả.',
  [-106]: 'Máy tính đang không có kết nối mạng.',
  [-102]: 'Trang web từ chối kết nối.',
  [-118]: 'Trang web phản hồi quá lâu.',
  [-7]: 'Trang web phản hồi quá lâu.',
  [-101]: 'Kết nối bị ngắt giữa chừng.',
  [-310]: 'Trang web chuyển hướng quá nhiều lần.'
};

export function ErrorPanel({ error }: { error: TabError }) {
  if (error.category) return <BlockedPanel url={error.url} category={error.category} />;
  if (error.dns === 'checking') {
    return (
      <section role="status" className="grid h-full place-items-center bg-white p-8 text-slate-800 dark:bg-slate-900 dark:text-slate-100">
        <div className="max-w-md">
          <LoaderCircle className="size-10 animate-spin text-blue-600 dark:text-blue-400" aria-hidden />
          <h1 className="mt-4 text-xl font-semibold">Đang thử cách khác</h1>
          <p className="mt-2 text-slate-600 dark:text-slate-300">Trang chưa mở được. WebCRM đang kiểm tra xem mạng có chặn trang này không.</p>
        </div>
      </section>
    );
  }
  const [Icon, title, text] =
    error.kind === 'certificate'
      ? [ShieldAlert, 'Kết nối không an toàn', 'Chứng chỉ bảo mật của trang này không hợp lệ, nên WebCRM đã dừng kết nối để bảo vệ bạn.'] as const
      : error.kind === 'crashed'
        ? [TriangleAlert, 'Trang này đã ngừng hoạt động', 'Các tab khác không bị ảnh hưởng. Bạn có thể tải lại trang.'] as const
        : [WifiOff, 'Không mở được trang này', MESSAGES[error.code] ?? 'Không kết nối được tới trang web.'] as const;
  return (
    <section role="alert" className="grid h-full place-items-center bg-white p-8 text-slate-800 dark:bg-slate-900 dark:text-slate-100">
      <div className="max-w-md select-text">
        <Icon className="size-10 text-blue-600 dark:text-blue-400" aria-hidden />
        <h1 className="mt-4 text-xl font-semibold">{title}</h1>
        <p className="mt-2 text-slate-600 dark:text-slate-300">{text}</p>
        {error.dns === 'tried' && <p className="mt-2 text-slate-600 dark:text-slate-300">WebCRM đã thử DNS bảo mật nhưng vẫn không mở được. Trang có thể đang hỏng, hoặc mạng chặn theo cách mà chỉ VPN mới vượt qua được.</p>}
        <p className="mt-3 text-sm break-all text-slate-500 dark:text-slate-400">{error.url}</p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{error.description} ({error.code})</p>
        <button
          type="button"
          onClick={() => void window.webcrm.command('reload')}
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          <RotateCw className="size-4" aria-hidden /> Tải lại
        </button>
      </div>
    </section>
  );
}
