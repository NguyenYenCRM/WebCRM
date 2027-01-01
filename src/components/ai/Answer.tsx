import { parseAnswer, type AnswerPart } from '../../../shared/answer';

/**
 * Vẽ câu trả lời của AI bằng phần tử React, không bao giờ bằng HTML. Cố ý không nạp hình và không tạo liên kết:
 * một trang web có thể gài lời để AI đưa dữ liệu vào địa chỉ của hình hay liên kết.
 */
export function Answer({ text }: { text: string }) {
  return (
    <div className="space-y-1.5 text-sm break-words select-text">
      {parseAnswer(text).map((block, i) => {
        if (block.kind === 'code') return <pre key={i} className="overflow-x-auto rounded-lg bg-slate-500/10 p-2 text-xs">{block.text}</pre>;
        if (block.kind === 'heading') return <p key={i} className="pt-1 font-semibold"><Parts parts={block.parts} /></p>;
        if (block.kind === 'text') return <p key={i}><Parts parts={block.parts} /></p>;
        return (
          <p key={i} className="flex gap-2" style={{ paddingLeft: `${block.depth}rem` }}>
            <span className="shrink-0">{block.mark}</span>
            <span className="min-w-0"><Parts parts={block.parts} /></span>
          </p>
        );
      })}
    </div>
  );
}

const Parts = ({ parts }: { parts: AnswerPart[] }) => parts.map(({ text, style }, i) => {
  if (style === 'bold') return <strong key={i}>{text}</strong>;
  if (style === 'code') return <code key={i} className="rounded bg-slate-500/15 px-1 text-[0.8125rem]">{text}</code>;
  return text;
});
