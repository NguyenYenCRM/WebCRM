import { Search } from 'lucide-react';
import { useState, type FormEvent } from 'react';

export function SearchForm() {
  const [text, setText] = useState('');
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (text.trim()) void window.webcrm.navigate(text);
  };
  return (
    <form onSubmit={submit} className="mt-8 w-full max-w-2xl">
      <label className="glass flex h-14 items-center gap-3 rounded-2xl border border-white/60 px-5 shadow-lg shadow-blue-900/5 focus-within:ring-2 focus-within:ring-blue-500 dark:border-white/10">
        <Search className="size-5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden />
        <input
          autoComplete="off"
          spellCheck={false}
          aria-label="Tìm kiếm hoặc nhập địa chỉ"
          placeholder="Tìm kiếm hoặc nhập địa chỉ"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="h-full w-full bg-transparent text-lg outline-none placeholder:text-slate-500 dark:placeholder:text-slate-400"
        />
      </label>
    </form>
  );
}
