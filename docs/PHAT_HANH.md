# Phát hành bản mới qua GitHub

## Cách hoạt động

- WebCRM hỏi `api.github.com` bản phát hành mới nhất của kho ghi ở `updateRepository` trong `package.json`. Để trống thì phần cập nhật tắt.
- Kho chứa bộ cài phải **công khai**. Ứng dụng không mang theo token, nên không đọc được kho riêng tư. Mã nguồn có thể ở một kho riêng tư khác.
- Ứng dụng chọn file theo máy, tải khi người dùng bấm, rồi so mã SHA-256 mà GitHub công bố. File không khớp thì bị xóa.
- Windows: ứng dụng chạy bộ cài rồi tự mở lại. Mac và Ubuntu: người dùng tự thay bản cũ bằng file đã tải, vì bản Mac chưa có chữ ký của Apple và cài `.deb` cần mật khẩu quản trị.
- Mã SHA-256 không giúp gì nếu tài khoản GitHub bị chiếm. Hãy bật xác thực hai bước cho tài khoản.

| Máy | File |
| --- | --- |
| Windows 10, 11 | `WebCRM-<phiên bản>-Windows-Setup.exe` |
| macOS 13 trở lên | `WebCRM-<phiên bản>-Mac.zip` |
| macOS 10.15 đến 12 | `WebCRM-<phiên bản>-Mac-Catalina-den-Monterey.zip` |
| Ubuntu | `WebCRM-<phiên bản>-Ubuntu.deb` |

Không đổi các tên này, vì bản đang cài trên máy người dùng tìm file theo tên.

## Ra bản mới

1. Tăng `version` trong `package.json` (chạy `npm version 0.8.0 --no-git-tag-version`), rồi đưa thay đổi lên GitHub.
2. Tạo thẻ: `git tag v0.8.0` và `git push origin v0.8.0`.
3. GitHub chạy `.github/workflows/release.yml`: kiểm thử, tạo bộ cài trên máy Windows, Mac và Ubuntu, cài và mở thử từng bản (`tests/e2e/installed.mjs`, ảnh chụp nằm trong mục Artifacts của lần chạy), rồi tạo bản phát hành **nháp**.
4. Mở mục Releases, sửa phần ghi chú (người dùng đọc được trong ứng dụng), thử bộ cài, rồi bấm **Publish release**. Từ lúc này WebCRM trên các máy mới thấy bản mới.

Nếu bộ cài nằm ở kho khác với mã nguồn, tạo khóa truy cập loại fine-grained chỉ có quyền Contents: Read and write trên kho đó, rồi lưu vào kho mã nguồn: Settings > Secrets and variables > Actions, tên `RELEASE_TOKEN`.
