import { EyeOff } from 'lucide-react';
import { SearchForm } from './SearchForm';

const FORGOTTEN = ['Lịch sử các trang bạn mở', 'Cookie, đăng nhập và dữ liệu website', 'Quyền đã cấp cho website trong phiên này'];
const KEPT = ['File bạn đã tải xuống', 'Dấu trang bạn đã lưu', 'Những gì website, nơi làm việc hoặc nhà mạng ghi nhận được'];

/** Không hiện lối tắt hay website gần đây, để người đứng cạnh không thấy. */
export function PrivatePage() {
  return (
    <main className="chrome-surface flex h-full flex-col items-center overflow-y-auto px-6 pt-[12vh] pb-8 text-slate-100">
      <EyeOff className="size-16 text-violet-300" aria-hidden />
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">Cửa sổ riêng tư</h1>
      <SearchForm />
      <div className="mt-8 grid w-full max-w-2xl gap-6 text-sm sm:grid-cols-2">
        <Section title="Bị xóa khi đóng mọi cửa sổ riêng tư" items={FORGOTTEN} />
        <Section title="Vẫn còn lại" items={KEPT} />
      </div>
    </main>
  );
}

function Section({ title, items }: { title: string; items: string[] }) {
  return (
    <section>
      <h2 className="font-semibold text-violet-200">{title}</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-300">{items.map((i) => <li key={i}>{i}</li>)}</ul>
    </section>
  );
}
