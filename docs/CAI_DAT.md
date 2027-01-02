# Hướng dẫn cài WebCRM

Bộ cài chưa có chữ ký của Microsoft và Apple, nên lần đầu mở máy sẽ cảnh báo. Chỉ bỏ qua cảnh báo khi file lấy từ chính dự án của bạn.

## Windows 10 hoặc 11 (64-bit)

1. Bấm đúp `WebCRM-0.9.0-Windows-Setup.exe`.
2. Nếu hiện "Windows đã bảo vệ PC của bạn" (Windows protected your PC), bấm **Thông tin thêm** (More info), rồi **Vẫn chạy** (Run anyway).
3. WebCRM tự cài cho tài khoản đang dùng, không cần quyền quản trị, rồi tự mở. Biểu tượng nằm ở màn hình nền và menu Start.

Nếu Windows 11 chặn hẳn và không có nút Vẫn chạy, máy đang bật Smart App Control. Tính năng này không cho mở riêng một ứng dụng chưa ký. Khi đó hãy chạy từ mã nguồn (xem README), hoặc ký số bộ cài.

Gỡ cài đặt: Cài đặt > Ứng dụng > WebCRM > Gỡ cài đặt.

## Mac

1. Chọn file theo phiên bản macOS (menu Apple > Giới thiệu về máy Mac này). Mỗi file chạy được trên cả chip Apple và chip Intel.
   - macOS 13 Ventura trở lên: `WebCRM-0.9.0-Mac.dmg`
   - macOS 10.15 Catalina, 11 Big Sur, 12 Monterey: `WebCRM-0.9.0-Mac-Catalina-den-Monterey.dmg`
2. Bấm đúp file .dmg, rồi kéo biểu tượng **WebCRM** sang thư mục **Applications** (Ứng dụng) nằm bên cạnh, thay bản cũ nếu có.
3. Mở WebCRM. macOS báo không kiểm tra được ứng dụng; bấm **Xong** (Done) hoặc **Hủy**, đừng chọn Chuyển vào thùng rác.
4. Cho phép mở:
   - macOS 13 trở lên: **Cài đặt hệ thống > Quyền riêng tư & Bảo mật**, kéo xuống, bấm **Vẫn mở** (Open Anyway), rồi xác nhận.
   - macOS 10.15 đến 12: **Tùy chọn hệ thống > Bảo mật & Quyền riêng tư > Chung**, bấm **Vẫn mở** (Open Anyway).

**Lưu ý về bản cho Mac cũ.** Bản này dùng Electron 32 với nhân Chrome 128, ngừng nhận bản vá bảo mật từ tháng 3 năm 2025, vì các bản mới hơn không chạy trên Catalina. Nên tránh dùng cho ngân hàng hoặc tài khoản quan trọng, và nâng macOS lên 13 nếu máy hỗ trợ. Tab mở lại chỉ còn trang cuối, không còn các trang trước đó để bấm Quay lại.

macOS có thể hỏi quyền dùng "WebCRM Safe Storage" trong Chuỗi khóa. Đó là khóa mã hóa cookie; hãy chọn **Luôn cho phép**. Máy có thể hỏi lại sau mỗi lần nâng cấp vì ứng dụng chưa có chữ ký cố định.

Gỡ cài đặt: kéo WebCRM trong thư mục Ứng dụng vào thùng rác.

## Ubuntu (22.04 trở lên, 64-bit Intel/AMD)

1. Mở Terminal tại thư mục chứa file rồi chạy `sudo apt install ./WebCRM-0.9.0-Ubuntu.deb`.
2. Mở WebCRM từ danh sách ứng dụng, hoặc gõ `webcrm`.

Gỡ cài đặt: `sudo apt remove webcrm`.

## Android (8 trở lên)

1. Trên điện thoại hoặc máy tính bảng, tải `WebCRM-0.9.0-Android.apk` rồi mở file.
2. Android hỏi có cho trình duyệt đang dùng cài ứng dụng không: bật **Cho phép từ nguồn này**, quay lại và bấm **Cài đặt**.
3. Nếu Play Protect cảnh báo ứng dụng lạ, bấm **Chi tiết khác** rồi **Vẫn cài đặt**. Chỉ làm vậy khi file lấy từ chính dự án của bạn.
4. Muốn dùng làm trình duyệt chính: **Cài đặt > Ứng dụng > Ứng dụng mặc định > Ứng dụng trình duyệt > WebCRM**.

Từ năm 2027 Google mở rộng việc xác minh nhà phát triển ra toàn cầu. Khi áp dụng ở Việt Nam, máy có thể đòi bật "Cho phép ứng dụng từ nhà phát triển chưa xác minh" trong Tùy chọn cho nhà phát triển, và phải chờ 24 giờ. Đăng ký tài khoản phân phối giới hạn (miễn phí) của Google thì tránh được bước này.

## iPhone và iPad

Xem [CAI_IPHONE_IPAD.md](CAI_IPHONE_IPAD.md). Lần đầu cần một máy Mac.

## Tải video và MP3 (máy tính)

Khi trang có video, nút **Tải video** hiện cạnh thanh địa chỉ. Lần đầu, bấm **Cài bộ tải video** để chọn được độ phân giải và tải MP3 (khoảng 55 MB trên Windows, 45 MB trên Ubuntu, 95 đến 110 MB trên Mac). Trên Ubuntu cần có ffmpeg: `sudo apt install ffmpeg`; bộ cài `.deb` tự cài sẵn.

Không tải được video có khóa bản quyền (Netflix và tương tự), video đòi đăng nhập hoặc trả phí, và buổi phát trực tiếp chưa kết thúc. Một số trang cấm tải trong điều khoản của họ; chỉ tải nội dung bạn có quyền dùng.

Trên macOS 10.15 và 11, YouTube có thể không tải được.

## Dữ liệu của bạn

Dấu trang, lịch sử, hồ sơ và cài đặt nằm ở `%APPDATA%\WebCRM` (Windows) `~/Library/Application Support/WebCRM` (Mac) hoặc `~/.config/WebCRM` (Ubuntu). Gỡ hoặc nâng cấp ứng dụng không xóa thư mục này. Bản cài dùng chung dữ liệu với bản chạy bằng `npm start`, nên hãy đóng một bản trước khi mở bản kia. Bản cài mã hóa cookie, vì vậy sau khi dùng bản cài mà quay lại `npm start`, bạn có thể phải đăng nhập lại các website.

## Nâng cấp

Từ bản 0.12.0, WebCRM tự cập nhật. Mỗi giờ nó hỏi GitHub một lần, tự tải bản mới trong lúc bạn dùng, và không bao giờ tự đóng khi bạn đang dùng. Dữ liệu và các tab được giữ nguyên. Tắt được ở **Cài đặt > Giới thiệu và cập nhật > Tự cập nhật**.

- Windows, Mac: bản mới tự cài rồi mở lên khi bạn đóng WebCRM. Muốn dùng ngay thì bấm **Cập nhật ngay**, WebCRM mở lại cùng các tab. Trên Mac, WebCRM phải nằm trong thư mục Ứng dụng; nếu macOS không cho tự thay (ứng dụng chưa có chữ ký Apple), WebCRM đưa file ra thư mục Tải xuống và chỉ cách thay. Khi bản cũ chưa có phần trao khóa, hoặc khi bạn tự cài bằng file `.dmg`, macOS hỏi một lần "WebCRM wants to access key…": nhập mật khẩu đăng nhập Mac rồi bấm **Always Allow**. Các lần tự cập nhật sau đó không hỏi nữa.
- Ubuntu: bấm **Cập nhật ngay** rồi nhập mật khẩu của máy.
- Android: lần đầu bấm **Cập nhật ngay** trong Cài đặt và cho phép WebCRM cài ứng dụng. Sau đó, trên Android 12 trở lên, bản mới tự cài khi bạn rời WebCRM khoảng 15 phút. Android cũ hơn hỏi lại mỗi lần.
- iPhone và iPad: Apple không cho ứng dụng cài ngoài App Store tự cập nhật. WebCRM chỉ báo có bản mới; bạn cài lại từ máy Mac như lần đầu.

Từ bản 0.7.0 đến 0.11.0, WebCRM chỉ báo có bản mới, nên bạn phải tự cài một lần nữa để lên 0.12.0:

- Windows: bấm Tải bản mới, rồi Cài và mở lại.
- Mac: bấm Tải bản mới, thoát WebCRM, giải nén file, kéo WebCRM vào thư mục Ứng dụng và chọn Thay thế.
- Ubuntu: bấm Tải bản mới rồi chạy lệnh mà WebCRM hiện ra.
- Android: mở **Cài đặt**, bấm Tải bản mới, mở file vừa tải và bấm Cập nhật.

Bản 0.6.0 trở về trước chưa có mục này, nên lần đầu phải tự tải và cài đè.
