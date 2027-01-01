import { randomUUID } from 'node:crypto';
import type { WebContents } from 'electron';
import type { PageRequest, RequestAnswer } from '../../../shared/tools';

type Question = PageRequest extends infer R ? (R extends PageRequest ? Omit<R, 'id'> : never) : never;
const MAX_PER_TAB = 3;

/** Câu hỏi đang chờ của từng tab. Trang rời đi hoặc tab đóng thì coi như bị từ chối. */
export class PageRequests {
  private pending: { view: PageRequest; contents: WebContents; settle(answer: RequestAnswer): void }[] = [];

  constructor(private onChanged: (contents: WebContents) => void) {}

  ask(contents: WebContents, question: Question): Promise<RequestAnswer> {
    if (this.pending.filter((p) => p.contents === contents).length >= MAX_PER_TAB) return Promise.resolve(null);
    return new Promise((settle) => {
      this.pending.push({ view: { id: randomUUID(), ...question } as PageRequest, contents, settle });
      this.onChanged(contents);
    });
  }

  for(contents: WebContents): PageRequest | null {
    return this.pending.find((p) => p.contents === contents)?.view ?? null;
  }

  answer(contents: WebContents, id: string, answer: RequestAnswer): void {
    this.finish(contents, (p) => p.view.id === id, answer);
  }

  cancel(contents: WebContents): void {
    this.finish(contents, () => true, null);
  }

  private finish(contents: WebContents, match: (p: PageRequests['pending'][number]) => boolean, answer: RequestAnswer): void {
    const done = this.pending.filter((p) => p.contents === contents && match(p));
    if (done.length === 0) return;
    this.pending = this.pending.filter((p) => !done.includes(p));
    for (const p of done) p.settle(answer);
    this.onChanged(contents);
  }
}
