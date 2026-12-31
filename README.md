# WebCRM 0.9.0

Trình duyệt web cá nhân cho Windows, macOS và Ubuntu, làm bằng Electron, React và TypeScript; bản Android, iPhone và iPad nằm trong [mobile/](mobile/README.md). Đã có: tab, điều hướng, dấu trang, lịch sử, tải xuống, hồ sơ, cửa sổ riêng tư, quyền website, cài đặt, trang tab mới, công cụ trang, đọc PDF, đồng bộ dấu trang, tải video và tiện ích mở rộng. Phần đã xong và chưa xong ghi ở [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md).

## Cài bằng bộ cài

Xem [docs/CAI_DAT.md](docs/CAI_DAT.md). Cách này không cần Node.js.

## Chạy từ mã nguồn

1. Cài [Node.js](https://nodejs.org) bản LTS (từ 22.12 trở lên).
2. Mở Terminal (Mac) hoặc PowerShell (Windows) tại thư mục này.
3. Chạy `npm install` một lần. Lệnh này tải cả Electron, khoảng vài trăm MB.
4. Chạy `npm start` để mở WebCRM.

Cần macOS 13 trở lên, hoặc Windows 10/11 bản 64-bit.

## Phím tắt

| Việc | Windows | Mac |
| --- | --- | --- |
| Tab mới, đóng tab, khôi phục tab | Ctrl+T, Ctrl+W, Ctrl+Shift+T | Cmd+T, Cmd+W, Cmd+Shift+T |
| Cửa sổ mới | Ctrl+N | Cmd+N |
| Cửa sổ riêng tư mới | Ctrl+Shift+N | Cmd+Shift+N |
| Xóa dữ liệu duyệt web | Ctrl+Shift+Delete | Cmd+Shift+Delete |
| Cài đặt | Ctrl+, | Cmd+, |
| Tìm trong trang, kết quả sau | Ctrl+F, F3 | Cmd+F, Cmd+G |
| Phóng to, thu nhỏ, về 100% | Ctrl++, Ctrl+-, Ctrl+0 | Cmd++, Cmd+-, Cmd+0 |
| Mở file PDF | Ctrl+O | Cmd+O |
| In | Ctrl+P | Cmd+P |
| Toàn màn hình | F11 | Ctrl+Cmd+F |
| Xem mã nguồn, công cụ nhà phát triển | Ctrl+U, F12 | Cmd+Option+U, Cmd+Option+I |
| Tới thanh địa chỉ | Ctrl+L | Cmd+L |
| Tải lại, tải lại bỏ qua cache | Ctrl+R, Ctrl+Shift+R | Cmd+R, Cmd+Shift+R |
| Tab sau, tab trước | Ctrl+Tab, Ctrl+Shift+Tab | Ctrl+Tab, Ctrl+Shift+Tab |
| Tab thứ 1 đến 8, tab cuối | Ctrl+1…8, Ctrl+9 | Cmd+1…8, Cmd+9 |
| Quay lại, tiến tới | Alt+←, Alt+→ | Cmd+[, Cmd+] |
| Lưu trang vào dấu trang | Ctrl+D | Cmd+D |
| Quản lý dấu trang | Ctrl+Shift+O | Cmd+Shift+O |
| Hiện hoặc ẩn thanh dấu trang | Ctrl+Shift+B | Cmd+Shift+B |
| Lịch sử | Ctrl+H | Cmd+Y |
| Tải xuống | Ctrl+J | Cmd+J |
| Mở địa chỉ đang gõ trong tab mới | Alt+Enter | Option+Enter |

Trên Mac, Cmd+Tab là phím chuyển ứng dụng của hệ điều hành nên WebCRM dùng Ctrl+Tab. Cmd+H là phím ẩn ứng dụng nên lịch sử dùng Cmd+Y.

## Nâng cấp từ bản cũ

Giải nén bản mới vào thư mục mới rồi chạy lại `npm install` và `npm start`. Dấu trang, lịch sử và tab nằm ngoài thư mục mã nguồn nên được giữ nguyên.

Ra bản mới và cập nhật qua GitHub: [docs/PHAT_HANH.md](docs/PHAT_HANH.md).

## Dành cho lập trình viên

| Lệnh | Việc |
| --- | --- |
| `npm run dev` | Chạy có tự nạp lại giao diện |
| `npm run build` | Build vào `out/` |
| `npm run typecheck` | Kiểm tra kiểu |
| `npm run dist:win` | Tạo bộ cài Windows (chạy trên Windows; trên Linux cần Wine có cả bản 32-bit và chạy bằng người dùng thường) |
| `npm run dist:mac` | Tạo .dmg và .zip cho macOS 13 trở lên, chạy trên cả hai loại chip (trên Linux cần `llvm-lipo`, `rcodesign`, `zip`, và chỉ ra .zip) |
| `npm run dist:mac-cu` | Tạo .dmg và .zip cho macOS 10.15 đến 12, dùng Electron 32 |
| `npm run dist:ubuntu` | Tạo .deb cho Ubuntu (chạy trên Linux) |
| `npm run test:sqlite-cu` | Kiểm thử dữ liệu trên thư viện SQLite của bản Mac cũ (Linux, Node 22) |
| `npm test` | Unit test |
| `npm run test:e2e` | Mở ứng dụng thật và thử tự động (Linux không màn hình: thêm `xvfb-run -a` và cần một trình quản lý cửa sổ như openbox) |

Kiến trúc và các rủi ro: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Cấu hình đóng gói: `electron-builder.cjs`, kết quả nằm trong `dist/`.
