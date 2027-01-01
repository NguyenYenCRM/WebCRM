# WebCRM trên điện thoại và máy tính bảng

Electron không chạy trên Android hay iOS, nên đây là ứng dụng riêng gồm hai phần:

- `ui/`: giao diện React, dùng chung cho mọi máy. Lấy lại từ bản máy tính phần nhận diện địa chỉ, đọc RSS, nhập dấu trang và kiểm tra bản mới.
- `android/` (Kotlin, dùng Android System WebView) và `ios/` (Swift, dùng WebKit): khung web của từng tab, cookie, tải file, quyền, chia sẻ, in.

Giao diện nằm dưới, khung web đè lên đúng vùng giao diện chừa ra. Hai phần nói chuyện qua cầu nối mô tả trong `ui/src/native.ts`. Chỉ khung giao diện có cầu nối; website không thấy nó.

## Có gì

Tab, tab riêng tư (cookie riêng, bị xóa khi đóng tab riêng tư cuối cùng), thanh địa chỉ có gợi ý, bốn cột tin có hình, lối tắt, dấu trang có thư mục, nhập và xuất dấu trang HTML, lịch sử, tải xuống, tìm trong trang, in và lưu PDF, bản máy tính của trang, cỡ chữ, sáng và tối, màu nhấn, công cụ tìm kiếm, xóa dữ liệu, mở lại tab lần trước, chặn trang nguy hiểm, khiêu dâm và cờ bạc (`Safety.kt`, `Safety.swift`, cùng danh sách với bản máy tính), kiểm tra bản mới.

Các chức năng dưới đây dùng chung phần lõi với bản máy tính, chỉ khác chỗ nối với máy:

| Chức năng | Phần lõi | Android | iPhone, iPad |
| --- | --- | --- | --- |
| Đăng nhập, đồng bộ dấu trang | `shared/sync/`, `ui/src/library.ts` | `Network.kt` | `Requests.swift` |
| Trợ lý AI | `electron/main/ai/`, `ui/src/ai.ts` | `Network.kt` | `Requests.swift` |
| Mật khẩu | `shared/login-form.ts`, `ui/src/passwords.ts` | `Secrets.kt` (Android Keystore) | `Secrets.swift` (Keychain) |
| Chặn quảng cáo | `resources/adblock.json.gz`, `ui/src/ads.ts`, `ui/ad-rules.ts` | `Ads.kt` xét từng yêu cầu | `PageTools.swift`, WebKit tự lọc |
| Trang bị mạng chặn tên | `shared/dns.ts`, `ui/src/dns.ts` | `SecureDns.kt` | `SecureDns.swift`, từ iOS 17 |
| Dịch trang | `electron/translate/core.ts`, `ui/src/translate.ts` | file ngôn ngữ ở `files/models` | file ngôn ngữ ở `Application Support` |

Mã `ui/agent/` chạy trong trang chính của mỗi tab để đọc chữ, điền mật khẩu, ẩn hộp quảng cáo và thay bản dịch. Trên iPhone nó ở một thế giới JavaScript riêng; trên Android nó chung thế giới với trang, nên nó lấy đường dây về rồi xóa khỏi `window` trước khi mã của trang chạy. Giao diện luôn lấy địa chỉ trang từ phần chạy trên máy, không tin địa chỉ do trang tự khai.

DNS bảo mật: khung web của hai hệ điều hành không cho chọn máy chủ DNS nhưng cho chọn proxy, nên ứng dụng mở một proxy SOCKS5 nhỏ chỉ nghe trên chính máy đó, hỏi tên qua 1.1.1.1 hoặc 8.8.8.8 rồi nối thẳng tới website. Android không cho ứng dụng chặn các ứng dụng khác dùng cổng này khi nó đang mở.

## Khác bản máy tính

- Chưa có nhiều hồ sơ, hình nền tùy chọn, tải video, tiện ích mở rộng, và trợ lý AI chạy bằng Ollama.
- Mật khẩu chỉ nằm trên từng máy, không đồng bộ. Khung nhúng không được tự điền và không được dịch.
- Android: cần Android System WebView đủ mới (có `DOCUMENT_START_SCRIPT`) để dịch, ẩn hộp quảng cáo, lưu mật khẩu và để trợ lý AI đọc trang.
- iPhone, iPad: mở trang bị mạng chặn tên cần iOS 17.
- Thư mục dấu trang chỉ có một cấp; thư mục lồng nhau được ghi thành "Cha / Con".
- Tab mở lại chỉ còn trang cuối, không còn các trang trước đó.
- Dữ liệu lưu trong file JSON riêng của ứng dụng, không dùng SQLite.
- Website đòi đăng nhập kiểu hộp thoại HTTP chưa được hỗ trợ.
- Android: chưa tải được file do trang tự tạo (`blob:`, `data:`); máy có WebView quá cũ thì không có tab riêng tư.
- iPhone, iPad: không đặt làm trình duyệt mặc định được, vì Apple phải cấp phép riêng.

## Chạy và thử

| Lệnh | Việc |
| --- | --- |
| `npm run mobile:build` | Tạo giao diện vào `ui/dist`, cần làm trước khi mở Android Studio hoặc Xcode |
| `npm run mobile:test` | Thử giao diện trong Chrome với phần chạy trên máy giả |
| `cd mobile/android && ./gradlew assembleDebug` | Tạo bản Android để thử (cần Android SDK) |

`tests/android.mts` và `ios/WebCRMUITests` chạy ứng dụng thật trên máy giả lập với website của `tests/site-server.mjs`. GitHub chạy cả hai trong `.github/workflows/mobile.yml`.

Kết quả từng lần chạy nằm ở mục Checks của đề xuất trên GitHub. Chưa thử trên máy thật.
