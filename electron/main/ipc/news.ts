import { NEWS_CHANNELS as C } from '../../../shared/news';
import { listNews } from '../news';
import type { Handle } from './library';
import { asBoolean } from './validate';

export function registerNewsIpc(handle: Handle): void {
  handle(C.list, (_c, fresh) => listNews(asBoolean(fresh)));
}
