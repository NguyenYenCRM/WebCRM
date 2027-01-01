import { AArrowDown, AArrowUp, Pause, Play, Square, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReaderArticle, ReaderBlock, ReaderRun } from '../../../shared/tools';
import { setPreference, usePreference } from '../../stores/preferences';
import { IconButton } from '../browser/IconButton';
import { SELECT } from '../settings/Controls';
import { speechLang, useReadAloud } from './use-read-aloud';

const SIZES = ['16', '18', '20', '24', '28', '32'] as const;
const THEMES = {
  white: ['Trắng', 'bg-white text-slate-900'],
  sepia: ['Giấy ngà', 'bg-[#f6ecd9] text-[#3b2f20]'],
  dark: ['Tối', 'bg-slate-900 text-slate-200']
} as const;
const RATES = ['0.75', '1', '1.25', '1.5', '2'];
const textOf = (block: ReaderBlock): string => ('runs' in block ? block.runs.map((r) => r.text).join('') : '');

export function ReaderPage({ tabId }: { tabId: string }) {
  const [article, setArticle] = useState<ReaderArticle | null>(null);
  useEffect(() => {
    let current = true;
    void window.webcrm.tools.reader().then((a) => current && setArticle(a));
    return () => { current = false; };
  }, [tabId]);
  return article && <Article article={article} />;
}

function Article({ article }: { article: ReaderArticle }) {
  const size = usePreference('reader.size');
  const theme = usePreference('reader.theme');
  const [rate, setRate] = useState('1');
  const page = useRef<HTMLElement>(null);
  const parts = useMemo(() => [article.title, ...article.blocks.map(textOf)], [article]);
  const lang = useMemo(() => speechLang(parts.join(' ').slice(0, 5000), article.lang), [parts, article.lang]);
  const speech = useReadAloud(parts, lang, Number(rate));
  const resize = (step: number): void => {
    const next = SIZES[SIZES.indexOf(size) + step];
    if (next) void setPreference('reader.size', next);
  };
  useEffect(() => page.current?.focus(), []);
  useEffect(() => {
    page.current?.querySelector(`[data-part="${speech.current}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [speech.current]);

  const reading = (part: number): string => (part === speech.current ? 'rounded bg-blue-500/20 shadow-[0_0_0_0.3em] shadow-blue-500/20' : '');
  return (
    <div className="flex h-full flex-col">
      <div role="toolbar" aria-label="Công cụ chế độ đọc" className="chrome-surface flex h-11 shrink-0 items-center gap-1 px-3 text-sm text-slate-800 dark:text-slate-100">
        {speech.state === 'playing'
          ? <IconButton icon={Pause} label="Tạm dừng đọc" onClick={speech.pause} />
          : <IconButton icon={Play} label={speech.state === 'paused' ? 'Đọc tiếp' : 'Đọc to'} disabled={!speech.available} onClick={() => speech.play()} />}
        {speech.state !== 'stopped' && <IconButton icon={Square} label="Thôi đọc" onClick={speech.stop} />}
        {speech.available
          ? <select aria-label="Tốc độ đọc" value={rate} onChange={(e) => setRate(e.target.value)} className={SELECT}>{RATES.map((r) => <option key={r} value={r}>{r.replace('.', ',')}×</option>)}</select>
          : <span className="truncate text-xs">Máy này chưa có giọng đọc {lang === 'vi' ? 'tiếng Việt' : 'cho ngôn ngữ của bài'}.</span>}
        <span className="flex-1" />
        <IconButton icon={AArrowDown} label="Chữ nhỏ hơn" disabled={size === SIZES[0]} onClick={() => resize(-1)} />
        <IconButton icon={AArrowUp} label="Chữ lớn hơn" disabled={size === SIZES.at(-1)} onClick={() => resize(1)} />
        <select aria-label="Màu nền" value={theme} onChange={(e) => void setPreference('reader.theme', e.target.value as keyof typeof THEMES)} className={SELECT}>
          {Object.entries(THEMES).map(([id, [label]]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <IconButton icon={X} label="Thoát chế độ đọc" onClick={() => void window.webcrm.command('toggle-reader')} />
      </div>
      <main
        ref={page} tabIndex={-1} lang={article.lang || undefined} style={{ fontSize: `${size}px` }}
        onKeyDown={(e) => { if (e.key === 'Escape') void window.webcrm.command('toggle-reader'); }}
        className={`min-h-0 flex-1 overflow-y-auto leading-[1.75] outline-none select-text ${THEMES[theme][1]}`}
      >
        <article className="mx-auto max-w-[42em] px-[1.5em] py-[2em] break-words">
          <h1 data-part={0} className={`text-[1.7em] leading-tight font-bold ${reading(0)}`}>{article.title}</h1>
          {(article.byline || article.site) && <p className="mt-[0.6em] text-[0.8em] opacity-75">{[article.byline, article.site].filter(Boolean).join(' · ')}</p>}
          <hr className="my-[1.4em] border-current opacity-20" />
          {article.blocks.map((block, i) => <Block key={i} block={block} index={i} reading={reading(i + 1)} />)}
        </article>
      </main>
    </div>
  );
}

function Block({ block, index, reading }: { block: ReaderBlock; index: number; reading: string }) {
  if (block.type === 'image') return <Picture index={index} alt={block.alt} />;
  if (block.type === 'code') return <pre className="my-[1em] overflow-x-auto rounded-lg bg-slate-500/15 p-[1em] text-[0.85em]">{block.text}</pre>;
  const inside = <span data-part={index + 1} className={reading}>{block.runs.map((run, i) => <Run key={i} run={run} />)}</span>;
  if (block.type === 'heading') return <h2 className="mt-[1.5em] mb-[0.5em] text-[1.25em] leading-snug font-semibold">{inside}</h2>;
  if (block.type === 'quote') return <blockquote className="my-[1em] border-l-4 border-blue-500 pl-[1em]">{inside}</blockquote>;
  if (block.type === 'item') return <p className="my-[0.4em] ml-[1.4em] list-item list-disc">{inside}</p>;
  return <p className="my-[1em]">{inside}</p>;
}

function Run({ run }: { run: ReaderRun }) {
  const style = `${run.bold ? 'font-bold' : ''} ${run.italic ? 'italic' : ''}`;
  if (!run.href) return <span className={style}>{run.text}</span>;
  const { href } = run;
  return (
    <a
      href={href} title={href} className={`${style} underline decoration-blue-500 underline-offset-2`}
      onClick={(e) => { e.preventDefault(); void window.webcrm.navigate(href, e.ctrlKey || e.metaKey); }}
      onAuxClick={(e) => { e.preventDefault(); if (e.button === 1) void window.webcrm.navigate(href, true); }}
    >{run.text}</a>
  );
}

/** Chỉ tải ảnh khi người đọc sắp cuộn tới. */
function Picture({ index, alt }: { index: number; alt: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const holder = useRef<HTMLElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      void window.webcrm.tools.readerImage(index).then((url) => (url ? setSrc(url) : setFailed(true)));
    }, { root: holder.current?.closest('main') ?? null, rootMargin: '600px' });
    if (holder.current) observer.observe(holder.current);
    return () => observer.disconnect();
  }, [index]);
  if (failed) return null;
  return (
    <figure ref={holder} className="my-[1.2em] min-h-4">
      {src && <img src={src} alt={alt} draggable={false} onError={() => setFailed(true)} className="mx-auto max-h-[80vh] max-w-full rounded-lg" />}
    </figure>
  );
}
