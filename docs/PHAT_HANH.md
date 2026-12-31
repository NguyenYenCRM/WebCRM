# Phát hành bản mới qua GitHub

## Cách hoạt động

- WebCRM hỏi `api.github.com` bản phát hành mới nhất của kho ghi ở `updateRepository` trong `package.json`. Để trống thì phần cập nhật tắt.
- Kho chứa bộ cài phải **công khai**. Ứng dụng không mang theo token, nên không đọc được kho riêng tư.
- Ứng dụng chọn file theo máy, tải khi người dùng bấm, rồi so mã SHA-256 mà GitHub công bố. File không khớp thì bị xóa.
- Windows: ứng dụng chạy bộ cài rồi tự mở lại. Mac và Ubuntu: người dùng tự thay bản cũ bằng file đã tải, vì bản Mac chưa có chữ ký của Apple và cài `.deb` cần mật khẩu quản trị.
- Mã SHA-256 không giúp gì nếu tài khoản GitHub bị chiếm. Hãy bật xác thực hai bước cho tài khoản.

| Máy | File |
| --- | --- |
| Windows 10, 11 | `WebCRM-<phiên bản>-Windows-Setup.exe` |
| macOS 13 trở lên | `WebCRM-<phiên bản>-Mac.dmg` để cài, `.zip` cùng tên cho phần cập nhật |
| macOS 10.15 đến 12 | `WebCRM-<phiên bản>-Mac-Catalina-den-Monterey.dmg` để cài, `.zip` cùng tên cho phần cập nhật |
| Ubuntu | `WebCRM-<phiên bản>-Ubuntu.deb` |
| Android | `WebCRM-<phiên bản>-Android.apk` |
| iPhone, iPad | `WebCRM-<phiên bản>-iPhone-iPad-Xcode.zip` để cài từ máy Mac, `-chua-ky.ipa` cho người có công cụ ký riêng |

Không đổi các tên này, vì bản đang cài trên máy người dùng tìm file theo tên.

## Khóa ký Android

Android chỉ cho cài đè khi bản mới được ký bằng cùng một khóa. Khóa nằm ở secret `ANDROID_SIGNING_KEY` của kho (Settings > Secrets and variables > Actions), là file PKCS12 đổi sang base64. Giữ một bản sao ở nơi riêng tư, không đưa vào kho mã. Thiếu secret này thì bản phát hành chỉ có file cho máy tính.

## Ra bản mới

0. Chạy `npm run blocklist` để danh sách chặn kèm trong bộ cài là mới nhất.
1. Tăng `version` trong `package.json` (chạy `npm version 0.9.0 --no-git-tag-version`), và `MARKETING_VERSION`, `CURRENT_PROJECT_VERSION` trong `mobile/ios/WebCRM.xcodeproj/project.pbxproj` (0.9.0 là 900), rồi đưa thay đổi lên GitHub.  Viết lại `docs/GHI_CHU_BAN_MOI.md`: đây là ghi chú người dùng đọc trong ứng dụng khi có bản mới.
2. Trên trang kho, mở **Actions > Phát hành > Run workflow** và bấm nút xanh.
3. GitHub chạy `.github/workflows/release.yml`: kiểm thử, tạo bộ cài trên máy Windows, Mac và Ubuntu, cài và mở thử từng bản (`tests/e2e/installed.mjs`, ảnh chụp nằm trong mục Artifacts của lần chạy), rồi lập bản phát hành **nháp**. Mất khoảng 10 phút, lâu hơn khi GitHub thiếu máy Mac.
4. Mở mục Releases, sửa phần ghi chú (người dùng đọc được trong ứng dụng), thử bộ cài, rồi bấm **Publish release**. Từ lúc này WebCRM trên các máy mới thấy bản mới.

Bản Mac cũ được mở thử trên macOS 15, vì GitHub không còn máy macOS 10.15 đến 12.
