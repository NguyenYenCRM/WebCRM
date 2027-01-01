/** Câu trả lời của AI viết kiểu Markdown, tách thành khối để giao diện vẽ bằng phần tử React, không bao giờ bằng HTML. */
export type AnswerBlock =
  | { kind: 'code'; text: string }
  | { kind: 'heading'; parts: AnswerPart[] }
  | { kind: 'text'; parts: AnswerPart[] }
  | { kind: 'item'; mark: string; depth: number; parts: AnswerPart[] };
export interface AnswerPart { text: string; style: 'bold' | 'code' | null }

export function parseAnswer(text: string): AnswerBlock[] {
  return text.split(/^```.*$/m).flatMap((piece, i): AnswerBlock[] => (i % 2 === 1
    ? [{ kind: 'code', text: piece.replace(/^\n|\n$/g, '') }]
    : piece.split('\n').filter((line) => line.trim()).map(parseLine)));
}

function parseLine(line: string): AnswerBlock {
  const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
  if (heading) return { kind: 'heading', parts: parseParts(heading[1]!.replace(/\*\*/g, '')) };
  const item = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/.exec(line);
  if (item) return { kind: 'item', mark: /\d/.test(item[2]!) ? item[2]! : '•', depth: Math.min(3, Math.floor(item[1]!.length / 2)), parts: parseParts(item[3]!) };
  return { kind: 'text', parts: parseParts(line) };
}

function parseParts(text: string): AnswerPart[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).filter(Boolean).map((part) => {
    if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) return { text: part.slice(2, -2), style: 'bold' };
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) return { text: part.slice(1, -1), style: 'code' };
    return { text: part, style: null };
  });
}
