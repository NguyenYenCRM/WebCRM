import { clipboard } from 'electron';
import { AI_SITE_INFO, type AiChoice, type AiSite, type AiSiteCommand, type AiSiteState, type PanelBounds } from '../../../shared/ai-sites';
import type { BrowserWindowController } from '../browser-window';
import { popupSiteMenu } from '../menu';
import { Tab, type TabHost } from '../tab';
import { readPage } from './page-text';
import { pagePrompt } from './prompt';

const COPY_LIMIT = 30_000;

/**
 * Trang AI chính thức mở trong bảng trợ lý của một cửa sổ. Người dùng tự đăng nhập, tự gõ và tự gửi như trong một tab;
 * WebCRM không đọc phiên đăng nhập, không bấm hộ và không đọc câu trả lời. Dùng lại Tab để có cùng các lớp bảo vệ.
 */
export class AiSitePanel {
  private tab: Tab | null = null;
  private bounds: PanelBounds | null = null;

  constructor(
    private readonly c: BrowserWindowController,
    private choice: AiChoice,
    private readonly save: (choice: AiChoice) => void,
    private readonly onChange: (state: AiSiteState) => void
  ) {
    c.window.once('closed', () => this.tab?.destroy());
  }

  state(): AiSiteState {
    const tab = this.tab?.destroyed ? null : this.tab;
    const error = !tab?.showsError ? null : tab.isBlocked ? 'WebCRM đang chặn trang này theo cài đặt Chặn trang xấu.' : 'Không mở được trang này. Hãy kiểm tra mạng rồi thử lại.';
    return { choice: this.choice, loading: tab?.contents.isLoadingMainFrame() ?? false, error };
  }

  choose(choice: AiChoice): void {
    if (choice !== this.choice) {
      this.close();
      this.choice = choice;
      this.save(choice);
    }
    this.show();
    this.onChange(this.state());
  }

  place(bounds: PanelBounds | null): void {
    const opened = !this.bounds && bounds;
    this.bounds = bounds;
    this.show();
    if (opened && this.tab) this.tab.contents.focus();
  }

  command(command: AiSiteCommand): void {
    const site = this.site;
    if (!site) return;
    const { url } = AI_SITE_INFO[site];
    if (command === 'open-tab') return this.c.navigate(this.tab && /^https?:/.test(this.tab.currentUrl) ? this.tab.currentUrl : url, true);
    if (!this.tab) return this.show();
    this.tab.reload();
  }

  async copy(quote: string | null): Promise<void> {
    if (quote) return void clipboard.writeText(`Hãy giải thích đoạn này bằng tiếng Việt:\n\n${quote}`);
    const page = this.c.websiteContents;
    if (!page) throw new Error('Hãy mở một trang web trước.');
    clipboard.writeText(pagePrompt(await readPage(page, COPY_LIMIT)));
  }

  private get site(): AiSite | null {
    return this.choice === 'key' ? null : this.choice;
  }

  /** Chỉ tải trang khi bảng đang mở, để chọn sẵn một AI không làm WebCRM khởi động chậm. */
  private show(): void {
    if (this.bounds && this.site && !this.tab) {
      this.tab = new Tab(this.host());
      this.tab.load({ url: AI_SITE_INFO[this.site].url, upgraded: false });
    }
    this.c.setSideTab(this.tab, this.bounds);
  }

  private close(): void {
    const tab = this.tab;
    this.tab = null;
    this.c.setSideTab(null, null);
    tab?.destroy();
  }

  private host(): TabHost {
    const { c } = this;
    // Trang mở thêm từ trang AI, kể cả cửa sổ đăng nhập, nằm cạnh tab đang mở.
    const opener = (): Tab => c.tabs.activeTab!;
    return {
      window: c.window, profile: c.profile, session: c.session, closingWithSession: false,
      onTabChanged: (tab) => {
        if (tab !== this.tab) return;
        c.setSideTab(tab, this.bounds);
        this.onChange(this.state());
      },
      onTabDestroyed: (tab) => {
        if (tab !== this.tab) return;
        this.tab = null;
        c.setSideTab(null, null);
      },
      onTabCloseCancelled: () => undefined,
      onHtmlFullscreen: () => undefined,
      openUrl: (url, disposition) => c.openUrl(url, disposition, opener()),
      adoptPopup: (contents, background) => c.adoptPopup(contents, background, opener()),
      notify: (text, action) => c.notify(text, action),
      onPageLeft: (contents) => c.onPageLeft(contents),
      onVisited: () => c.onVisited(),
      onFavicon: (url, icon) => c.onFavicon(url, icon),
      attachPageHandlers: (tab) => {
        c.bindShortcuts(tab.contents);
        tab.contents.on('context-menu', (_e, params) => popupSiteMenu(c, tab, params));
      },
      blockReason: (url) => c.blockReason(url),
      rescueDns: (url, code) => c.rescueDns(url, code),
      isAdPopup: (url, from) => c.isAdPopup(url, from)
    };
  }
}
