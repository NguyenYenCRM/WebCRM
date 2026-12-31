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
| Tiện ích Chrome chỉ chạy được một phần trên Electron | Không hiện nút cho tới khi có phần dùng được |
| Đóng gói cho macOS phải khai báo lý do dùng camera, micrô, vị trí | Đã khai báo trong `electron-builder.cjs` |
| Phân phối trên macOS cần ký và chứng thực của Apple | Hiện chỉ ký tạm; cần tài khoản Apple Developer để hết cảnh báo |
| Một số dịch vụ có thể từ chối đăng nhập trong trình duyệt không quen | Cần thử với tài khoản thật |
