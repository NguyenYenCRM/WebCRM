import { session } from 'electron';
import { AI_CHANNELS } from '../../../shared/ai';
import type { BrowserWindowController } from '../browser-window';
import type { ProfileContext } from '../data-port';
import { Assistant } from './assistant';
import { AiKeys } from './keys';
import { AiClient, type Fetch } from './providers';

/** Gắn mỗi cửa sổ với một cuộc trò chuyện, mỗi hồ sơ với một bộ khóa. */
export class AiService {
  readonly client: AiClient;
  private keys = new WeakMap<ProfileContext, AiKeys>();
  private chats = new WeakMap<BrowserWindowController, Assistant>();

  constructor() {
    // Session riêng trong bộ nhớ: không cookie, không dính tới hồ sơ nào. Không theo chuyển hướng, để khóa không bị gửi sang nơi khác.
    const fetch: Fetch = (url, init) =>
      session.fromPartition('webcrm-ai').fetch(url, { ...init, credentials: 'omit', cache: 'no-store', redirect: 'error' });
    this.client = new AiClient(fetch);
  }

  /** Cửa sổ riêng tư dùng khóa của hồ sơ đứng sau nó. */
  keysOf(c: BrowserWindowController): AiKeys {
    const profile = c.profiles.normal(c.profile);
    let keys = this.keys.get(profile);
    if (!keys) this.keys.set(profile, (keys = new AiKeys(profile.store.settings)));
    return keys;
  }

  chatOf(c: BrowserWindowController): Assistant {
    let chat = this.chats.get(c);
    if (!chat) {
      const created = new Assistant(this.client, this.keysOf(c), (state) => c.sendToUi(AI_CHANNELS.changed, state));
      c.window.once('closed', () => created.dispose());
      this.chats.set(c, (chat = created));
    }
    return chat;
  }
}
