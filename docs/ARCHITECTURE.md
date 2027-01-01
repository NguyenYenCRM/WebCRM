# Kiến trúc WebCRM

```
┌───────────────────────── Main process (electron/main) ─────────────────────────┐
│ main.ts ─ WindowManager ─ BrowserWindowController (mỗi cửa sổ một)             │
│                              ├─ TabManager ─ Tab (mỗi tab một WebContentsView)  │
│                              └─ WebContentsView của giao diện điều khiển        │
│ SessionManager ─ PermissionManager ─ ProfileManager ─ SQLite (database/)       │
└──────────▲──────────────────────────────────────────────────▲──────────────────┘
           │ IPC có kiểm tra nơi gửi và dữ liệu                │ không có IPC, không có preload
┌──────────┴─────────────┐                        ┌───────────┴──────────────────┐
│ Giao diện (src/, React)│                        │ Website và trang tab mới     │
│ webcrm://ui            │                        │ session riêng của hồ sơ      │
│ preload: window.webcrm │                        │ sandbox, không thấy Node.js  │
└────────────────────────┘                        └──────────────────────────────┘
```

## Quyết định chính

- **Main giữ toàn bộ trạng thái.** Giao diện chỉ nhận bản sao và gửi lệnh, nên không có hai nơi cùng quyết định thứ tự tab.
- **Giao diện phủ cả cửa sổ, nằm dưới trang web.** Khi cần vẽ đè (gợi ý địa chỉ, hộp thoại), view giao diện được đưa lên trên với nền trong suốt. Giao diện báo chiều cao của khung qua `setInsets`; thêm thanh dấu trang hoặc sidebar chỉ cần đổi con số này.
- **Trang nội bộ dùng `webcrm://`, không dùng `file://`.** Chỉ session của giao diện phục vụ `webcrm://ui`.
- **Trang tab mới và cài đặt do giao diện vẽ.** Tab chỉ giữ một trang trống ở `webcrm://newtab/` hoặc `webcrm://settings/` để có địa chỉ và Back/Forward. Lối tắt và lịch sử vì thế không bao giờ đi vào session dùng chung với website.
- **Cài đặt khai báo ở một bảng** (`shared/settings.ts`): giá trị ban đầu và các giá trị được nhận. Main kiểm tra theo bảng này rồi mới lưu.
- **Preload không được nạp thư viện.** Nó chạy trong sandbox nên chỉ import file chứa tên kênh, ví dụ `shared/settings-api.ts`.
- **Phím tắt bắt ở `before-input-event`** của mọi webContents. Trên macOS có thêm thanh menu hệ thống.
- **Tab khôi phục được để ngủ** cho tới khi người dùng chuyển sang.

- **Phiên riêng tư là một `ProfileContext` khác**, dùng partition ngẫu nhiên không có `persist:` và kho nằm trong bộ nhớ. Dấu trang và cài đặt vẫn của hồ sơ. Mọi cửa sổ riêng tư của một hồ sơ dùng chung phiên này; cửa sổ cuối đóng thì phiên bị hủy.
- **Quyền gắn với website ở thanh địa chỉ.** Câu hỏi hiện trong khung trình duyệt, không nằm trên trang, và biến mất khi trang rời đi.
- **Phiên tab được lưu theo từng hồ sơ.** Khi mở lại, ứng dụng vào hồ sơ dùng sau cùng.

## Chỗ gắn dữ liệu

`ProfileContext` (trong `electron/main/data-port.ts`) mang mọi dữ liệu của một hồ sơ, nên không lẫn giữa các hồ sơ:

- `data`: phiên, tab vừa đóng, công cụ tìm kiếm và gợi ý, qua giao diện `ProfileDataPort`.
- `store`: kho SQLite đầy đủ trong `electron/database/`.
- `downloads`: `DownloadTracker`, nối sự kiện tải xuống của Electron Session với SQLite.

Bảng dấu trang, lịch sử và tải xuống dùng API khai báo ở `shared/library.ts`, xử lý ở `electron/main/ipc/library.ts`. Khi dữ liệu đổi, main báo tên chủ đề và giao diện tự đọc lại, nên mọi cửa sổ luôn khớp nhau. Nếu không mở được file dữ liệu, ứng dụng dùng file tạm và báo cho người dùng.

## Phiên bản chính

Electron 45.8.3, React 19, TypeScript 7, Vite 8 (qua electron-vite 6), Tailwind 4. SQLite dùng `node:sqlite` có sẵn trong Electron, không cần biên dịch module native cho từng hệ máy. `tldts` cung cấp danh sách đuôi tên miền để phân biệt địa chỉ với từ khóa.

## Bản cho máy Mac cũ

Electron bỏ macOS 10.15 từ bản 33, macOS 11 từ bản 38 và macOS 12 từ bản 44. Vì vậy `WEBCRM_LEGACY=1` build cùng mã nguồn cho Electron 32 vào `out-legacy/`. Khác biệt chỉ nằm ở hai chỗ: `electron/legacy/sqlite.ts` thay `node:sqlite` (chưa có trong Node 20) bằng better-sqlite3, và `electron/main/tab-history.ts` xử lý việc thiếu `navigationHistory.restore`.

## Rủi ro

| Rủi ro | Cách xử lý |
| --- | --- |
| Bản cho Mac cũ dừng ở Chrome 128, không còn được vá | Ghi rõ trong hướng dẫn cài; người dùng macOS 13 trở lên dùng bản chính |
| Lỗ hổng Chromium | Phải nâng Electron thường xuyên và chạy lại kiểm thử |
| `node:sqlite` chưa được Node.js xếp là ổn định hoàn toàn | Chỉ `electron/database/db.ts` và `index.ts` chạm tới nó |
| Tiện ích Chrome chỉ chạy được một phần trên Electron | Báo giới hạn của từng tiện ích trước khi cài (`limitsOf`) |
| Một bộ nghe `session.webRequest` của WebCRM làm tắt webRequest và declarativeNetRequest của mọi tiện ích | Không gắn bộ nghe nào trên session của hồ sơ thường; chặn quảng cáo và tiêu đề "Không theo dõi" đi qua tiện ích kèm sẵn |
| Electron 32 sập khi `session.fetch` chạy trên session có tiện ích lọc mạng | `SessionManager.guardFetch` chuyển các yêu cầu đó sang session trống trên mọi hồ sơ của bản Mac cũ |
| Đóng gói cho macOS phải khai báo lý do dùng camera, micrô, vị trí | Đã khai báo trong `electron-builder.cjs` |
| Phân phối trên macOS cần ký và chứng thực của Apple | Hiện chỉ ký tạm; cần tài khoản Apple Developer để hết cảnh báo |
| Một số dịch vụ có thể từ chối đăng nhập trong trình duyệt không quen | Cần thử với tài khoản thật |

## Chặn trang nguy hiểm, khiêu dâm, cờ bạc

- `scripts/build-blocklist.mjs` gộp bảy danh sách công khai (hostsVN, StevenBlack, phishdestroy/destroylist: MIT; The Block List Project: Unlicense) thành `resources/blocklist.bin`. File chỉ chứa 6 byte đầu của SHA-256 mỗi tên miền, không có tên trang nào. Danh sách 1 triệu tên miền phổ biến của Cisco Umbrella được dùng để loại các trang bị liệt kê nhầm; tên cần loại bằng tay nằm ở `NEVER`.
- `electron/main/safety/safety-guard.ts` tra ngay trên máy, không gửi địa chỉ đi đâu. `Tab` hỏi nó ở mọi đường mở trang: thanh địa chỉ, liên kết, chuyển hướng, lùi, tiến, tải lại, mở lại tab, cửa sổ mới, khung nhúng. Không dùng `session.webRequest`, nên hình ảnh và script lấy từ trang xấu không bị chặn riêng.
- Trang bị chặn không được tải. Trang cảnh báo do giao diện vẽ, trang đang xem còn nguyên bên dưới. Trang nguy hiểm có nút vẫn mở (nhớ tới khi tắt ứng dụng); hai loại kia chỉ mở được qua Cài đặt.
- `.github/workflows/blocklist.yml` tạo lại danh sách mỗi ngày vào nhánh `danh-sach-chan`. Bản máy tính hỏi bản mới mỗi 6 giờ, điện thoại hỏi khi danh sách quá 3 ngày. File hỏng, thiếu hoặc cũ hơn thì bị bỏ qua. Lịch của GitHub chỉ chạy khi file này nằm ở nhánh mặc định.

## Chặn quảng cáo

- `scripts/build-adblock.mjs` đổi EasyList (CC BY-SA 3.0), hostsVN (MIT) và `scripts/adblock-vn.txt` của WebCRM thành `resources/adblock.json.gz`, viết sẵn theo dạng quy tắc declarativeNetRequest. ABPVN không dùng được vì giấy phép GPL-3.0. Báo Việt Nam nào còn sót chỗ trống quảng cáo thì thêm dòng vào `adblock-vn.txt`.
- Hồ sơ thường (`ExtensionAdBlocker`): WebCRM tự ghi một tiện ích Chromium vào thư mục `ad-blocker` rồi nạp nó, nên chạy song song được với tiện ích của người dùng. Tiện ích này không hiện trong danh sách Tiện ích mở rộng. Nó chặn yêu cầu mạng, ẩn phần tử, sửa dữ liệu của trình phát YouTube và gửi tiêu đề "Không theo dõi".
- Phiên riêng tư (`PrivateAdBlocker`): Chromium không cho nạp tiện ích vào session trong bộ nhớ, nên dùng `webRequest` với `matcher.ts` và một preload chỉ chứa dữ liệu bộ lọc, không đưa hàm nào cho trang.
- Cửa sổ quảng cáo bật ra khi bấm: `Tab` hỏi `AdLists.blocksPopup`.
- Bộ lọc mới tải về từ nhánh `danh-sach-chan` có hiệu lực từ lần mở WebCRM kế tiếp.
- Không đếm được số quảng cáo đã chặn trên bản cho Mac cũ (Electron 32).

## Tải video và MP3

`electron/main/media/`:

- `detector.ts` hỏi chính trang web (thẻ video, danh sách tài nguyên đã nạp) khi trang tải xong và khi có tiếng hoặc hình bắt đầu phát. Không dùng `session.webRequest`, vì chỉ một bộ nghe ở đó là các tiện ích chặn quảng cáo ngừng hoạt động trên Electron 45.
- `tools.ts` và `tool-list.ts` cài yt-dlp, ffmpeg và một bộ chạy JavaScript vào `media-tools/` trong thư mục dữ liệu, khi người dùng bấm cài. Mọi file được kiểm tra mã SHA-256. yt-dlp tự lấy bản mới tối đa mỗi ngày một lần, khi người dùng mở bảng tải video.
- `formats.ts` rút danh sách của yt-dlp thành mỗi độ phân giải một dòng, ưu tiên H.264 vì máy nào cũng mở được.
- `media-download.ts` có cùng hình dạng với `DownloadItem` của Electron nên dùng chung danh sách tải xuống: tiến độ, tạm dừng, tiếp tục sau khi mở lại, hủy. Yêu cầu tải được cất trong cột `url_chain`, không đổi cơ sở dữ liệu. Phần đang tải nằm ở `media-temp/`.

File tải thẳng được thì Chromium tải, có cookie của người dùng. Phần do yt-dlp tải không nhận cookie, không giả vùng địa lý và không mở khóa bản quyền.

Giấy phép: các công cụ không nằm trong bộ cài hay kho mã. yt-dlp bản đóng gói và ffmpeg là GPL-3.0, QuickJS-NG và Deno là MIT. Nếu sau này đưa chúng vào bộ cài thì phải kèm giấy phép và mã nguồn tương ứng theo GPL.
