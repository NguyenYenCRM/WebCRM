# Cài WebCRM lên iPhone và iPad

Apple chỉ cho cài ứng dụng đã được ký bằng tài khoản của bạn, nên lần đầu cần một máy Mac. Cần iOS hoặc iPadOS 15 trở lên.

## Cách 1: tài khoản Apple miễn phí

Ứng dụng chạy 7 ngày rồi phải cài lại từ máy Mac, và mỗi máy chỉ được 3 ứng dụng kiểu này. Dữ liệu vẫn còn khi cài đè.

1. Trên Mac, cài **Xcode** từ App Store (bản 26 trở lên), mở một lần và cho nó tải phần iOS.
2. Giải nén `WebCRM-0.8.0-iPhone-iPad-Xcode.zip`, mở thư mục `ios`, bấm đúp `WebCRM.xcodeproj`.
3. Trong Xcode, vào **Xcode > Settings > Accounts**, bấm **+** và đăng nhập tài khoản Apple của bạn.
4. Bấm **WebCRM** ở đầu cột trái, chọn mục **WebCRM** dưới chữ Targets, mở thẻ **Signing & Capabilities**. Ở ô **Team**, chọn tên bạn (Personal Team). Nếu báo trùng tên, sửa **Bundle Identifier** thành tên khác, ví dụ thêm `.cua-toi` vào cuối.
5. Cắm iPhone hoặc iPad vào Mac bằng cáp, bấm **Tin cậy** trên máy. Trên iPhone, bật **Cài đặt > Quyền riêng tư & Bảo mật > Chế độ nhà phát triển**, rồi khởi động lại máy.
6. Trong Xcode, chọn máy của bạn ở thanh trên cùng rồi bấm nút **▶**.
7. Lần đầu mở, iPhone báo nhà phát triển chưa được tin cậy. Vào **Cài đặt > Cài đặt chung > Quản lý VPN & Thiết bị**, chọn tài khoản của bạn và bấm **Tin cậy**.

## Cách 2: tài khoản Apple Developer trả phí

Ứng dụng dùng được lâu dài, và cài được qua TestFlight mà không cần cắm cáp. Các bước trong Xcode giống như trên, chọn Team là tài khoản trả phí, rồi dùng **Product > Archive** để đưa lên TestFlight.

## File .ipa

`WebCRM-0.8.0-iPhone-iPad-chua-ky.ipa` chưa có chữ ký, không cài thẳng được. File này dành cho người đã có công cụ ký riêng.
