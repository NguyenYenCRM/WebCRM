import { AI_CHANNELS as C, AI_PROVIDERS, MAX_QUESTION } from '../../../shared/ai';
import { AI_SITE_CHANNELS as S, AI_SITE_COMMANDS, AI_SITES } from '../../../shared/ai-sites';
import type { AiKeys } from '../ai/keys';
import { readPage } from '../ai/page-text';
import type { AiService } from '../ai/service';
import type { BrowserWindowController } from '../browser-window';
import type { Handle } from './library';
import { asBoolean, asOneOf, asPanelBounds, asString, InvalidPayload } from './validate';

const CHECK_MS = 20_000;

export function registerAiIpc(handle: Handle, ai: AiService): void {
  const editable = (c: BrowserWindowController): AiKeys => {
    if (c.profile.isPrivate) throw new Error('Hãy đổi mục này ở cửa sổ thường.');
    return ai.keysOf(c);
  };
  /** Mọi cửa sổ của hồ sơ đọc lại. */
  const changed = (c: BrowserWindowController): void => c.libraryChanged('ai');

  handle(C.settings, (c) => ({ ...ai.keysOf(c).settings(), editable: !c.profile.isPrivate }));
  handle(C.setProvider, (c, provider) => {
    const keys = editable(c);
    keys.setProvider(asOneOf(provider, AI_PROVIDERS));
    if (keys.settings().ready) ai.siteOf(c).choose('key');
    changed(c);
  });
  handle(C.setModel, (c, value) => {
    const model = asString(value, 200);
    if (!/^[\w.:/@-]+$/.test(model)) throw new InvalidPayload('Tên mô hình không hợp lệ.');
    editable(c).setModel(model);
    changed(c);
  });
  handle(C.saveKey, async (c, value) => {
    const keys = editable(c);
    const key = asString(value, 1000).trim();
    if (!/^[\x21-\x7e]{8,}$/.test(key)) throw new Error('Khóa này không đúng dạng. Hãy chép lại cả khóa.');
    const { provider } = keys.settings();
    await ai.client.models(provider, key, AbortSignal.timeout(CHECK_MS));
    keys.save(provider, key);
    // Lưu cả lựa chọn mặc định, để lần cập nhật sau có đổi mặc định cũng không đổi dịch vụ của người dùng.
    keys.setProvider(provider);
    ai.siteOf(c).choose('key');
    changed(c);
  });
  handle(C.removeKey, (c) => {
    const keys = editable(c);
    keys.remove(keys.settings().provider);
    changed(c);
  });
  handle(C.models, (c) => {
    const keys = ai.keysOf(c);
    const { provider } = keys.settings();
    const key = keys.key(provider);
    return key === null ? [] : ai.client.models(provider, key, AbortSignal.timeout(CHECK_MS));
  });

  handle(S.state, (c) => ai.siteOf(c).state());
  handle(S.choose, (c, choice) => ai.siteOf(c).choose(choice === null ? null : asOneOf(choice, [...AI_SITES, 'key'])));
  handle(S.place, (c, bounds) => ai.siteOf(c).place(bounds === null ? null : asPanelBounds(bounds)));
  handle(S.command, (c, command) => ai.siteOf(c).command(asOneOf(command, AI_SITE_COMMANDS)));
  handle(S.copy, async (c) => {
    const chat = ai.chatOf(c);
    await ai.siteOf(c).copy(chat.state().quote);
    chat.quote(null);
  });

  handle(C.chat, (c) => ai.chatOf(c).state());
  handle(C.ask, (c, value, withPage) => {
    const question = asString(value, MAX_QUESTION).trim();
    if (!question) throw new InvalidPayload('Câu hỏi đang trống.');
    const page = asBoolean(withPage) ? c.websiteContents : null;
    if (withPage && !page) throw new Error('Hãy mở một trang web trước.');
    // Câu trả lời tới dần qua sự kiện, nên không giữ lời gọi này lại.
    void ai.chatOf(c).ask(question, page && ((limit) => readPage(page, limit)));
  });
  handle(C.stop, (c) => ai.chatOf(c).stop());
  handle(C.clear, (c) => ai.chatOf(c).clear());
  handle(C.dropQuote, (c) => ai.chatOf(c).quote(null));
}
