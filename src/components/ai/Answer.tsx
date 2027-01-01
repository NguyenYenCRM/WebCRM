import type { ReactNode } from 'react';

/**
 * Vẽ câu trả lời của AI bằng phần tử React, không bao giờ bằng HTML. Cố ý không nạp hình và không tạo liên kết:
 * một trang web có thể gài lời để AI đưa dữ liệu vào địa chỉ của hình hay liên kết.
 */
export function Answer({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const pieces = text.split(/^```.*$/m);
  pieces.forEach((piece, i) => {
    if (i % 2 === 1) {
      blocks.push(<pre key={`c${i}`} className="overflow-x-auto rounded-lg bg-slate-500/10 p-2 text-xs">{piece.replace(/^\n|\n$/g, '')}</pre>);
      return;
    }
    piece.split('\n').forEach((line, j) => {
      if (line.trim()) blocks.push(<Line key={`${i}.${j}`} line={line} />);
    });
  });
  return <div className="space-y-1.5 text-sm break-words select-text">{blocks}</div>;
}

function Line({ line }: { line: string }) {
  const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
  if (heading) return <p className="pt-1 font-semibold"><Inline text={heading[1]!.replace(/\*\*/g, '')} /></p>;
  const item = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/.exec(line);
  if (item) {
    const depth = Math.min(3, Math.floor(item[1]!.length / 2));
    return (
      <p className="flex gap-2" style={{ paddingLeft: `${depth}rem` }}>
        <span className="shrink-0">{/\d/.test(item[2]!) ? item[2] : '•'}</span>
        <span className="min-w-0"><Inline text={item[3]!} /></span>
      </p>
    );
  }
  return <p><Inline text={line} /></p>;
}

function Inline({ text }: { text: string }) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) => {
    if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) return <code key={i} className="rounded bg-slate-500/15 px-1 text-[0.8125rem]">{part.slice(1, -1)}</code>;
    return part;
  });
}
