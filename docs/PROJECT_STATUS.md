# Tiến độ WebCRM

Cập nhật: 2026-12-31, phiên bản 0.10.0

## Đã hoàn thành

**Giai đoạn 1:** cấu trúc thư mục, cấu hình bảo mật, cửa sổ chính có icon, thanh tiêu đề riêng cho Windows và Mac.

**Giai đoạn 2**
- Tab: mở, đóng, đóng các tab khác, đóng tất cả, khôi phục, ghim, nhân bản, kéo thả, tắt tiếng, favicon, trạng thái tải, nhiều cửa sổ.
- Điều hướng: Back, Forward, Reload, Stop, Home, trang lỗi, tự khôi phục khi một trang sập.
- Thanh địa chỉ: phân biệt địa chỉ và từ khóa; gợi ý từ lịch sử và công cụ tìm kiếm; chọn, thêm, sửa, xóa công cụ tìm kiếm.
- Cửa sổ bật lên tự mở bị chặn và có nút Mở.

**Giai đoạn 3**
- Dấu trang: nút ngôi sao, thanh dấu trang, thư mục, kéo thả, sửa, xóa, sắp xếp, tìm không dấu, nhập và xuất HTML.
- Lịch sử: theo ngày, tìm, xóa từng mục, theo website, theo khoảng thời gian, toàn bộ.
- Tải xuống: tiến trình, tốc độ, tạm dừng, tiếp tục (cả sau khi mở lại ứng dụng), hủy, tải lại, mở file, mở thư mục, chọn thư mục lưu, hỏi trước khi tải.
- Khôi phục phiên khi mở lại.

File chính của Giai đoạn 3: `shared/library.ts`, `electron/main/ipc/library.ts`, `electron/main/library-actions.ts`, `electron/main/download-tracker.ts`, `src/components/{bookmarks,history,downloads,sidebar}/`.

**Giai đoạn 4**
- Hồ sơ: tạo, đổi tên, ảnh đại diện, chuyển, xóa. Mỗi hồ sơ có cookie, dữ liệu website, dấu trang, lịch sử, tải xuống, quyền, cài đặt và tab riêng.
- Cửa sổ riêng tư: giao diện tím, session trong bộ nhớ, không ghi lịch sử. Cookie, quyền và danh sách tải xuống bị xóa khi cửa sổ riêng tư cuối cùng đóng. Trang đầu nói rõ những gì vẫn còn lại (file tải về, dấu trang đã lưu).
- Quyền: camera, micrô, vị trí, thông báo, đọc bộ nhớ tạm, MIDI phải hỏi; lựa chọn được nhớ theo website và hồ sơ. Cửa sổ bật lên bị chặn, có thể cho phép theo website. Bấm biểu tượng đầu thanh địa chỉ để xem và đổi; menu có danh sách mọi website.
- Xóa dữ liệu: lịch sử theo khoảng thời gian, danh sách tải xuống, cookie và dữ liệu website, bộ nhớ đệm, quyền; hoặc xóa dữ liệu của riêng một website.
- Rà soát bảo mật: mọi IPC mới kiểm tra nơi gửi và dữ liệu; website không có API nội bộ; khung nhúng không mượn được quyền thông báo hay camera; hid, usb, serial, mở ứng dụng khác và quay màn hình bị từ chối; `<webview>` bị chặn.

File chính của Giai đoạn 4: `shared/privacy.ts`, `electron/main/{profile-manager,permission-manager,window-manager}.ts`, `electron/main/ipc/privacy.ts`, `src/components/{profiles,privacy}/`, `src/pages/PrivatePage.tsx`, `tests/e2e/privacy.mts`.

**Giai đoạn 5**
- Trang cài đặt (Ctrl/Cmd+dấu phẩy), lưu riêng cho từng hồ sơ: trang khởi động, trang chủ, ngôn ngữ ưu tiên khi xem website, sáng/tối, sáu màu nhấn, bốn cỡ giao diện, trang tab mới, công cụ tìm kiếm, tải xuống, quyền mặc định và quyền từng website, website có cookie, chặn cửa sổ bật lên, yêu cầu không theo dõi, hồ sơ.
- Trang tab mới: ngày giờ, các ô tin, năm nền có sẵn hoặc ảnh từ máy. Cửa sổ riêng tư không hiện các mục này.
- Công cụ trang: tìm trong trang, thu phóng nhớ theo website, in, lưu PDF, toàn màn hình, xem mã nguồn, công cụ nhà phát triển (tắt được), sao chép địa chỉ trang.
- Thanh bên bật/tắt được. Lịch sử có biểu tượng website.
- Xóa toàn bộ lịch sử giờ xóa cả nút Back của tab đang mở, mức thu phóng đã nhớ và sổ ghi nội bộ của Chromium.
- Đã sửa: thoát ứng dụng rồi mở lại thì các tab được khôi phục không còn nằm trùng trong danh sách "vừa đóng".
- Đã sửa: cài hoặc cập nhật xong mà WebCRM không tự mở trên Windows (`build/installer.nsh`, `electron/main/install-update.ts`), và lần mở đầu bị khựng vì ghi biểu tượng dấu trang từng cái một (`electron/main/bookmark-icons.ts`). Đo lại bằng `node tests/e2e/first-run.mjs <file chạy>`.
- Đã sửa: thỉnh thoảng khi tắt WebCRM hiện hộp "A JavaScript error occurred in the main process" với dòng "Cơ sở dữ liệu đã đóng", vì bộ hẹn giờ chờ cài bản mới còn đọc danh sách tải xuống sau khi dữ liệu đã đóng (`electron/main/main.ts`, `tests/e2e/quit.mts`).

File chính của Giai đoạn 5: `shared/settings.ts`, `shared/settings-api.ts`, `electron/main/{preferences,internal-pages,page-tools,new-tab-data,site-data,pending-cleanup}.ts`, `electron/main/ipc/settings.ts`, `src/pages/{SettingsPage,NewTabPage}.tsx`, `src/components/{settings,newtab}/`, `electron/database/migrations/002-site-icons.ts`, `tests/e2e/tools.mts`.

**Giai đoạn 6**

- Bộ cài Windows `.exe` (64-bit) và bản `.zip` cho Mac, chưa ký bằng chứng chỉ.
- Bản 0.6.0: một file Mac chạy trên cả chip Apple và Intel (macOS 13 trở lên); bản riêng cho macOS 10.15 đến 12 dùng Electron 32; bộ cài `.deb` cho Ubuntu.
- Khóa các cờ của Electron: không chạy được như Node, không gỡ lỗi mã chính từ dòng lệnh, chỉ nạp mã trong `app.asar` và kiểm tra tính toàn vẹn của nó, cookie được mã hóa.
- Giảm dung lượng: file giao diện từ 936 KB còn 489 KB, chỉ giữ gói ngôn ngữ Việt và Anh.
- Hướng dẫn cài: `docs/CAI_DAT.md`.

File chính của Giai đoạn 6: `electron-builder.cjs`, `scripts/{build-mac,fetch-sqlite}.mjs`, `electron/legacy/sqlite.ts`, `electron/main/tab-history.ts`, `docs/CAI_DAT.md`.

**Bản 0.7.0**

- Trang tab mới có tám ô tin dưới ngày giờ: Giáo hội, Việt Nam, Quốc tế, Sức khỏe, Kinh tế, Công nghệ, Giáo dục, Thể thao (bản điện thoại có bốn ô đầu). Nguồn khai báo trong `electron/main/news-sources.ts`. Main tải tin bằng session riêng trong bộ nhớ, không cookie, chỉ chuyển chữ thuần và liên kết http(s) cho giao diện. Khi trang đang mở, tin tự làm mới mỗi 2 phút: mỗi lần chỉ hỏi các nguồn đã tới lượt, tối đa hai địa chỉ của một trang; nguồn đăng thưa hỏi lại sau tối đa 15 phút, nguồn lỗi sau tối đa 30 phút. Nguồn lỗi thì giữ tin cũ và ghi tên nguồn. Tắt được trong Cài đặt, Trang tab mới; cửa sổ riêng tư không có. Đã chạy với tin thật từ cả 11 địa chỉ RSS ngày 31/12/2026.
- Cột tin lấy từ 31 địa chỉ RSS của 19 trang và 13 kênh YouTube chính thức (`electron/main/news-sources.ts`). Cứ bốn chỗ có một video; bấm vào là xem ngay trong khung của YouTube (bản máy tính) hoặc mở trang YouTube trong tab (bản điện thoại). YouTube chỉ nhận yêu cầu phát khi người dùng bấm xem. Mỗi lượt mỗi nguồn một tin, nên báo đăng dày không chiếm hết cột; tin quá cũ (Giáo hội 7 ngày, Sức khỏe 3 ngày, hai cột kia 2 ngày) chỉ xếp sau cùng. Ở cột Quốc tế, hãng tin quốc tế (BBC, RFI, DW, NPR, AP, Snopes) xen kẽ với báo trong nước. Reuters, AFP không có RSS công khai dùng được; VOA Tiếng Việt ngừng đăng từ tháng 3/2025. Dùng chung cho bản điện thoại. Đã thử với tin thật trên Linux ngày 01/01/2027.
- Bản 0.7.1: mỗi tin có hình. Hình lấy từ RSS, nếu RSS không có thì lấy hình đại diện của trang bài viết. Main tải hộ hình (https, tên miền công khai, không SVG, tối đa 5 MB, không cookie) và đưa cho giao diện qua `webcrm://ui/news-image/`. Đã thử với tin thật ngày 31/12/2026: 80/80 tin có hình.
- Bản 0.7.2: kéo trang vào thanh dấu trang, từ biểu tượng ổ khóa, từ tab, từ địa chỉ đang bôi đen hoặc từ liên kết trong trang; thả lên thư mục thì lưu vào thư mục đó, trang đã lưu thì được chuyển tới chỗ thả. Mã ở `src/components/bookmarks/bar-drop.ts` và `bookmarkPage` trong `electron/main/browser-window.ts`. Chưa đổi thứ tự được bằng cách kéo các mục ngay trên thanh; làm việc đó trong bảng Dấu trang.
- Cập nhật qua GitHub Releases: `electron/main/updater.ts`, `shared/update.ts`, `src/components/settings/AboutSettings.tsx`. Kho đang đặt là `NguyenYenCRM/WebCRM`. Tự tải và tự cài: `electron/main/install-update.ts`, trên Android là `Updates.kt`. Bài thử `tests/e2e/self-update.mjs` cài bản cũ rồi để nó tự lên bản mới, chạy trong workflow Phát hành.
- Quy trình phát hành `.github/workflows/release.yml` và `docs/PHAT_HANH.md`, chạy trên GitHub từ ngày 31/12/2026.

**Bản 0.8.0**

- Ứng dụng cho Android 8 trở lên và iPhone, iPad từ iOS 15: xem [mobile/README.md](../mobile/README.md). Bản máy tính không đổi chức năng, chỉ tách danh sách nguồn tin ra `electron/main/news-sources.ts` để hai bản dùng chung.

**Bản 0.9.0** (máy tính; bản điện thoại không đổi chức năng)

- Trang tab mới: bỏ ô tìm kiếm ở giữa, logo lên gần thanh dấu trang. Tìm bằng thanh địa chỉ, có gợi ý từ dấu trang, lịch sử và công cụ tìm kiếm.
- Đọc PDF trong tab, mở file PDF trên máy (Ctrl/Cmd+O). Mã ở `electron/main/pdf-viewer.ts`.
- Đăng nhập email và đồng bộ dấu trang qua Supabase: `shared/sync/`, `electron/main/sync-manager.ts`, `server/supabase.sql`, hướng dẫn ở `docs/DONG_BO.md`. Máy chủ và khóa công khai nằm ở `syncServer` trong `package.json`.
- Tải video theo độ phân giải và MP3: `electron/main/media/`. yt-dlp và ffmpeg được tải và kiểm tra mã SHA-256 khi người dùng mở bảng tải video lần đầu, không nằm trong bộ cài. Video có khóa bản quyền thì không tải.
- Tiện ích mở rộng kiểu Chrome: `electron/main/extensions/`, thư viện `electron-chrome-extensions` 4.10.0 (MIT) được sửa lúc build trong `electron.vite.config.mts`. Không gắn bộ nghe `session.webRequest` nào lên session của hồ sơ, vì nó làm tắt mọi tiện ích chặn quảng cáo.

**Bản 0.11.0: mật khẩu** (máy tính)

- Hỏi lưu mật khẩu sau khi đăng nhập, tự điền, chọn giữa nhiều tài khoản, gợi ý mật khẩu mạnh khi đăng ký, hỏi cập nhật khi mật khẩu đổi.
- Cài đặt, Mật khẩu: tìm, xem, chép, sửa, xóa, thêm tay, kiểm tra mật khẩu yếu hoặc dùng chung, nhập và xuất CSV. Cách làm ở `docs/ARCHITECTURE.md`.
- Mỗi hồ sơ một kho, chỉ nằm trên máy, không đồng bộ. Muốn xem, chép, sửa hoặc xuất thì phải nhập mật khẩu đăng nhập máy (từ sau bản 0.13.0).
- Mật khẩu đã tự điền vào trang thì người ngồi trước máy vẫn có thể xem bằng nút hiện mật khẩu của chính trang đó. Tắt "Tự điền khi đăng nhập" nếu không muốn vậy.
- Chưa có passkey.

**Bản 0.10.0**

- Cảnh báo và chặn trang nguy hiểm, khiêu dâm, cờ bạc trên mọi bản, bật sẵn; tắt từng loại hoặc cho phép từng trang trong Cài đặt, Chặn trang xấu. Cách làm ở `docs/ARCHITECTURE.md`. Trang mới lập mà danh sách chưa có thì không bị chặn. Ai dùng máy cũng tắt được, chưa có mật khẩu khóa.
- Mở trang bị mạng chặn bằng DNS, trên máy tính (từ bản 0.11.0): tự nhận ra và mở lại bằng DNS bảo mật; chọn Tự động, Luôn dùng hoặc Tắt trong Cài đặt, Riêng tư và bảo mật. Cách làm ở `docs/ARCHITECTURE.md`.
- Danh sách tự cập nhật qua nhánh `danh-sach-chan`; nhánh này chỉ có sau lần chạy đầu của workflow "Danh sách chặn".
- Chuột phải trong giao diện: thanh địa chỉ và mọi ô nhập có menu Cắt, Sao chép, Dán. "Dán và mở địa chỉ" có ở thanh địa chỉ, chỗ trống của trang tab mới và menu của trang web. Mã ở `popupUiMenu` trong `electron/main/menu.ts`.
- Biểu tượng trên thanh dấu trang: biểu tượng lớn (trên 24 KB) trước đây bị bỏ, giờ được thu nhỏ (`electron/main/{site-icon,icon-parser}.ts`). Dấu trang chưa có biểu tượng thì WebCRM hỏi trang chủ của chính website đó, qua session riêng không cookie, tối đa 300 website mỗi lần mở, bỏ qua trang trong danh sách chặn (`electron/main/bookmark-icons.ts`).
- Mỗi tài khoản đồng bộ có hồ sơ riêng trên máy, không gộp dấu trang của hai tài khoản: xem `docs/DONG_BO.md`.

**Bản 0.11.0: trợ lý AI** (máy tính)

- Nút Trợ lý AI cạnh thanh địa chỉ, Ctrl/Cmd+Shift+Y, hoặc menu: hỏi đáp, tóm tắt trang đang mở, hỏi về đoạn đã bôi đen (chuột phải). Chọn Gemini, ChatGPT, Claude hoặc Ollama và nhập khóa trong Cài đặt, Trợ lý AI. Cách làm ở `docs/ARCHITECTURE.md`; bài thử ở `tests/e2e/ai.mts`.
- Mới thử với dịch vụ AI giả. Chưa có câu trả lời thật nào từ Gemini, OpenAI, Claude hay Ollama, vì môi trường thử không có khóa. Chưa đọc được file PDF và khung nhúng.

**Bản 0.11.0: dịch trang web** (máy tính)

- Mở trang tiếng nước ngoài thì hiện thanh hỏi dịch sang tiếng Việt, có "Luôn dịch" và "Không hỏi nữa" cho từng ngôn ngữ. Chế độ tự dịch, ngôn ngữ đích và các bộ đã tải nằm ở Cài đặt, Chung, Dịch trang web. Cũng có ở menu và chuột phải.
- Dịch từ 54 ngôn ngữ, ngay trên máy, miễn phí, không cần khóa. Lần đầu dùng một ngôn ngữ phải tải bộ của nó, khoảng 26 MB cho tiếng Anh, thêm 26 đến 50 MB cho mỗi tiếng khác.
- Chưa dịch: khung nhúng (iframe), chữ trong hình, PDF, tên tab. Cách làm ở `docs/ARCHITECTURE.md`; kiểm thử ở `tests/e2e/translate.mts`.

**Bản 0.11.0: bổ sung cho bằng Edge, Chrome, Cốc Cốc** (máy tính; điện thoại chưa có)

- Nhóm tab (tên, màu, thu gọn, nhớ khi mở lại), tìm tab và tab vừa đóng (Ctrl/Cmd+Shift+A), chia đôi màn hình, tab lâu không xem tự ngủ. Mã ở `electron/main/tab-manager.ts`, `electron/main/tools/tab-sleeper.ts`, `src/components/tabs/`, `src/components/browser/SplitView.tsx`.
- Chế độ đọc (F9, Mac: Cmd+Option+R) và đọc to bằng giọng của hệ điều hành; chụp ảnh phần đang xem hoặc cả trang (Ctrl/Cmd+Shift+S); đưa video ra cửa sổ nổi; chia sẻ màn hình khi họp; đăng nhập website kiểu hộp thoại HTTP. Mã ở `electron/main/tools/`, `src/components/{reader,tools}/`.
- Cài đặt: ô tìm kiếm, thông tin điền sẵn (địa chỉ, liên lạc), lấy dấu trang từ Cốc Cốc, Chrome, Edge, Brave, Chromium, trình duyệt mặc định, tăng tốc đồ họa, đặt lại cài đặt.
- Cố ý chưa làm: lưu thẻ thanh toán, vì cần cách bảo vệ riêng.
- Chưa kiểm chứng: đặt làm trình duyệt mặc định trên Windows và Mac thật, giọng đọc tiếng Việt thật, chia sẻ màn hình trên Mac (phải cấp quyền ghi màn hình), chia sẻ tiếng của máy trên Windows.

**Bản 0.11.0: chặn quảng cáo có sẵn** (máy tính)

- Bật sẵn, không cần cài tiện ích, chạy cả trong cửa sổ riêng tư. Nút hình khiên cạnh thanh địa chỉ cho biết số yêu cầu đã chặn và tắt được cho riêng từng trang; mục Chặn quảng cáo trong Cài đặt. Mã ở `electron/main/adblock/`, kiểm thử ở `tests/e2e/adblock.mts`, cách làm ở `docs/ARCHITECTURE.md`.
- "Yêu cầu không theo dõi" giờ chạy được cùng lúc với tiện ích lọc nội dung.
- Đã thử với trang chủ thật của VnExpress, Tuổi Trẻ, VietnamPlus. YouTube: đã thử phần sửa dữ liệu với nội dung trang thật, chưa xem được video nào vì YouTube đòi xác minh máy thử trên đám mây. YouTube hay đổi cách đưa quảng cáo nên phần này có lúc phải sửa lại.

**Bản 0.12.0: điện thoại theo kịp máy tính**

- Android, iPhone, iPad có thêm: đăng nhập và đồng bộ dấu trang, trợ lý AI (Gemini, ChatGPT, Claude), lưu và tự điền mật khẩu, chặn quảng cáo, mở trang bị mạng chặn tên, dịch trang ngay trên máy. Cách làm và phần còn khác bản máy tính: [mobile/README.md](../mobile/README.md).
- Máy tính: trong Cài đặt có sao lưu, khôi phục và xuất lịch sử.

**Trợ lý AI đăng nhập bằng tài khoản** (sau 0.12.0)

- Máy tính: nút Trợ lý AI hiện danh sách ChatGPT, Claude, Copilot, Gemini. Chọn một AI thì trang chính thức của nó mở trong bảng để đăng nhập, không cần khóa. Điện thoại: cùng danh sách, trang mở trong tab mới.
- Chưa đăng nhập thử bằng tài khoản thật ở trang nào, vì môi trường thử không mở được các trang đó. Bài thử dùng trang giả (`tests/e2e/ai.mts`, `mobile/tests/pages.mts`).

## Kết quả kiểm thử (Linux, Electron 45.8.3)

- Bộ cài `.exe`: cài, tạo lối tắt và gỡ đều được trong Wine (đã bỏ PowerShell giả của Wine). WebCRM không mở được trong Wine, và bản Electron gốc cũng vậy; trên Windows thật của GitHub thì cài và mở được.
- Bản đóng gói cho Linux với cùng cấu hình: mở được, vào được website, nhớ tab, cookie trên đĩa không ở dạng chữ thường.
- Bản Mac: mở được trên macOS 26 (chip Apple) và macOS 15 (chip Intel) của GitHub.
- Bản cho Mac cũ: chạy cùng mã trên Electron 32 cho Linux, 104 bước thử đạt (đã điều chỉnh phần Electron 32 không có), 31 kiểm thử dữ liệu đạt trên better-sqlite3.
- Bộ cài `.deb`: cài, mở, vào website, nhớ tab và gỡ được trên Ubuntu 24.04; trên 22.04 cài và mở được (máy của GitHub).
- Unit test: 171 đạt. Kiểm tra kiểu: không lỗi.
- Bản 0.9.0: 150 bước thử tự động đạt trên Electron 45 và 150 trên Electron 32 (30 tab và điều hướng, 19 dấu trang, lịch sử, tải xuống, 20 hồ sơ và riêng tư, 21 cài đặt và công cụ, 7 cập nhật, 8 tin RSS, 7 PDF, 11 đồng bộ, 10 tải video, 17 tiện ích). Gói `.deb` 0.9.0 cài và mở được trên Ubuntu 24.04.
- Thử tự động trên ứng dụng thật: 105 đạt trên Electron 45, 104 đạt trên Electron 32 ở bản 0.7.1 (7 về cập nhật, 8 về tin RSS, 30 về tab và điều hướng, 19 về dấu trang, lịch sử, tải xuống, 20 về hồ sơ, cửa sổ riêng tư, quyền và xóa dữ liệu, 21 về cài đặt, trang tab mới và công cụ trang), với website chạy trên máy cục bộ.
- Thử bằng chuột và bàn phím thật của hệ điều hành: kéo cửa sổ, phóng to, khôi phục, đổi kích thước, gõ địa chỉ, toàn màn hình, lưu dấu trang bằng phím và kéo dấu trang vào thư mục, bấm Cho phép camera, mở cửa sổ riêng tư từ menu hồ sơ, Ctrl+F, Ctrl và lăn chuột, F11, F12.

## Chưa kiểm chứng

- DNS bảo mật: thử với máy chủ DNS giả trên Linux, chưa thử với Cloudflare, Google và trang bị chặn thật ở Việt Nam, chưa thử trên bản cho macOS 10.15 đến 12.
- Bản 0.9.0 trên Windows và Mac thật: tải video và MP3 (cài bộ công cụ, ghép, dừng giữa chừng), tiện ích, nhớ đăng nhập đồng bộ bằng Chuỗi khóa, in PDF ra máy in.
- Tải video YouTube: YouTube đòi xác minh máy thử trên đám mây nên chưa tải được video nào. Facebook, TikTok, Vimeo, Dailymotion chưa thử. Trên macOS 10.15 và 11, YouTube có thể không tải được.
- GitHub đã cài và mở bản 0.7.1 trên Windows và macOS thật (mở, tin mới, vào website, lịch sử, mở lại tab). Chưa có người thử bằng tay trên hai hệ này: cảnh báo khi mở lần đầu, lời hỏi Chuỗi khóa của Mac, nút đèn giao thông, phím Cmd, thanh menu macOS, viền cửa sổ Windows, bộ gõ tiếng Việt.
- Camera và micrô được thử bằng thiết bị giả của Chromium. Lời hỏi quyền camera, micrô của macOS chưa được thử.
- Vị trí: đã thử hỏi và từ chối, chưa thử lấy được tọa độ thật. Trên Windows và Mac có thể cần dịch vụ định vị của hệ điều hành hoặc khóa API.
- Thông báo: đã thử cấp quyền, chưa thấy thông báo hiện trên Windows và Mac thật.
- In: mới kiểm tra tới bước gọi hộp thoại in, chưa in ra máy in thật.
- Hộp thoại chọn file và thư mục của hệ điều hành được thay bằng câu trả lời có sẵn khi thử tự động.
- Biểu tượng âm thanh khi trang đang phát tiếng chưa có kiểm thử.
- Trang kết quả của Google, Bing, Yahoo và việc đăng nhập tài khoản chưa được thử.

## Website thật

Đã mở example.com, Wikipedia tiếng Việt (bấm liên kết, Back, Forward) và DuckDuckGo. Gợi ý từ khóa của Google, DuckDuckGo, Yahoo hoạt động; Bing không trả gợi ý từ máy thử. DuckDuckGo đòi xác minh người dùng vì máy thử nằm trên đám mây.

## Giới hạn hiện tại

- DNS bảo mật không vượt được kiểu chặn theo địa chỉ IP hoặc theo tên trong kết nối mã hóa; các kiểu đó cần VPN. Trang chặn do nhà mạng hiện ra qua http thì WebCRM không tự nhận ra, hãy chọn Luôn dùng. Bộ tải video (yt-dlp) vẫn dùng DNS của mạng.
- Bản cho macOS 10.15 đến 12 dùng Electron 32.3.3 (Chrome 128), không còn được vá bảo mật; tab mở lại không giữ các trang trước đó.
- Tiện ích mở rộng: cài từ Chrome Web Store, file .crx/.zip hoặc thư mục; không tự cập nhật. Chưa chạy: quyền activeTab, thanh bên, phím tắt, đăng nhập qua tài khoản Google, tab mới thay thế. Không chạy trong cửa sổ riêng tư.
- Giao diện chỉ có tiếng Việt. Mục ngôn ngữ trong cài đặt áp dụng cho website.
- Sáng/tối là cài đặt chung của Electron, nên khi mở cùng lúc hai hồ sơ có lựa chọn khác nhau, cả ứng dụng theo cửa sổ đang dùng.
- "Yêu cầu không theo dõi" được gửi qua HTTP; mã trong trang đọc `navigator.doNotTrack` sẽ không thấy.
- Danh sách dữ liệu website chỉ gồm website có cookie. Dùng "Xóa dữ liệu duyệt web" để xóa cả các website còn lại.
- Bảng lịch sử hiện tối đa 1.000 mục, các mục cũ hơn tìm bằng ô tìm kiếm.
- Tải nối tiếp sau khi mở lại cần máy chủ hỗ trợ; nếu không thì tải lại từ đầu.
- Website kiểm tra `Notification.permission` thấy "denied" cho tới khi được cho phép, vì Electron chỉ cho trả lời có hoặc không. Website nào không gọi lời hỏi vì thế thì bật Thông báo ở biểu tượng đầu thanh địa chỉ.
- Xóa cookie và bộ nhớ đệm luôn xóa toàn bộ, không theo khoảng thời gian.
- Thư mục của hồ sơ đã xóa được dọn trống ngay, phần còn lại bị xóa ở lần mở ứng dụng kế tiếp.
- Đóng cửa sổ có nhiều tab mà chọn "Ở lại" ở một trang: các tab khác vẫn đóng, lấy lại bằng Ctrl/Cmd+Shift+T.

## Tiếp theo

- Thử bộ cài trên máy Windows và Mac thật, sửa lỗi nếu có.
- Ký số nếu muốn hết cảnh báo hoặc gửi cho người khác.
- Công cụ đóng gói (electron-builder) có 8 cảnh báo lỗ hổng từ `npm audit`; các gói này chỉ dùng lúc đóng gói, không nằm trong ứng dụng.
