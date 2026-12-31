# WebCRM trên điện thoại và máy tính bảng

Electron không chạy trên Android hay iOS, nên đây là ứng dụng riêng gồm hai phần:

- `ui/`: giao diện React, dùng chung cho mọi máy. Lấy lại từ bản máy tính phần nhận diện địa chỉ, đọc RSS, nhập dấu trang và kiểm tra bản mới.
- `android/` (Kotlin, dùng Android System WebView) và `ios/` (Swift, dùng WebKit): khung web của từng tab, cookie, tải file, quyền, chia sẻ, in.

Giao diện nằm dưới, khung web đè lên đúng vùng giao diện chừa ra. Hai phần nói chuyện qua cầu nối mô tả trong `ui/src/native.ts`. Chỉ khung giao diện có cầu nối; website không thấy nó.

## Có gì

Tab, tab riêng tư (cookie riêng, bị xóa khi đóng tab riêng tư cuối cùng), thanh địa chỉ có gợi ý, bốn cột tin có hình, lối tắt, dấu trang có thư mục, nhập và xuất dấu trang HTML, lịch sử, tải xuống, tìm trong trang, in và lưu PDF, bản máy tính của trang, cỡ chữ, sáng và tối, màu nhấn, công cụ tìm kiếm, xóa dữ liệu, mở lại tab lần trước, kiểm tra bản mới.

## Khác bản máy tính

- Chưa có nhiều hồ sơ, hình nền tùy chọn, và đồng bộ với máy tính. Chuyển dấu trang bằng cách xuất file ở máy này rồi nhập ở máy kia.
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

Kết quả ngày 31/12/2026: iPhone 17 giả lập (iOS 26) đạt 6/6 bài; iPad giả lập chạy tới bài thứ 5 thì lượt chạy bị dừng, chưa có kết quả cuối. Android 16 giả lập đạt 13/15 bước; hai bước hỏng do chữ gõ tự động vào thanh địa chỉ bị mất, nên nút Quay lại sau khi bấm liên kết và liên kết tự mở tab mới chưa được xác nhận trên Android. Chưa thử trên máy thật.
