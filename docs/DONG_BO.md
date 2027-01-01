# Đăng nhập và đồng bộ dấu trang

Mỗi hồ sơ thuộc về một tài khoản email. Dấu trang và thư mục được gộp với tài khoản rồi hiện ngay trên thanh dấu trang. Dấu trang luôn nằm trên máy, nên không có mạng hay máy chủ tạm dừng thì vẫn dùng bình thường; thay đổi được giữ lại và gửi sau.

## Dấu trang tự có, không phải nhập tay

Google đóng Chrome Sync với trình duyệt khác từ 15/3/2021, và Microsoft không có API công khai cho mục ưa thích của Edge, nên WebCRM không lấy được dấu trang từ hai tài khoản đó qua mạng. Thay vào đó nó đọc file dấu trang của Edge, Chrome, Cốc Cốc, Brave ngay trên máy, đúng một lần cho mỗi hồ sơ:

- Mở WebCRM lần đầu mà chưa có dấu trang nào: lấy từ trình duyệt đang dùng. Nếu các trình duyệt đăng nhập email khác nhau thì chỉ lấy theo email dùng gần nhất.
- Đăng nhập vào tài khoản còn trống: lấy từ trình duyệt đang đăng nhập đúng email đó. Chỉ có trình duyệt của email khác thì hỏi trước.

Muốn lấy thêm lúc nào cũng được: bấm nút **Đồng bộ** cạnh trợ lý AI rồi chọn trình duyệt. Dấu trang được chép thêm vào thanh, mục đã có thì bỏ qua.

Ảnh tài khoản trên thanh công cụ cũng tự có: lấy ảnh mà Google đưa khi đăng nhập bằng Google, hoặc ảnh của đúng email đó trong Edge, Chrome, Cốc Cốc trên máy. Không thấy thì hiện chữ cái đầu. Người dùng chọn ảnh khác trong Cài đặt, mục Đăng nhập, đồng bộ; ảnh chỉ nằm trên máy, không gửi lên máy chủ.

Không có bước tạo tài khoản: email chưa có tài khoản thì được tạo với mật khẩu vừa gõ.

## Nhiều người dùng chung một máy

- Hồ sơ đã gắn với một tài khoản thì giữ nguyên cho tài khoản đó, kể cả sau khi đăng xuất. Người khác đăng nhập thì WebCRM mở hồ sơ riêng của họ (tạo mới nếu chưa có) trong một cửa sổ khác: dấu trang, lịch sử, cookie, tab, tiện ích đều tách hẳn.
- Hồ sơ chưa gắn với tài khoản nào mà đã có dấu trang thì WebCRM hỏi chúng là của ai. "Của tôi" thì gộp vào tài khoản, "Của người khác" thì mở hồ sơ riêng.
- Hồ sơ không có mật khẩu: ai ngồi vào cùng tài khoản Windows hay macOS đều mở được mọi hồ sơ. Muốn kín hẳn thì mỗi người dùng một tài khoản của hệ điều hành.

## Dựng máy chủ (làm một lần)

1. Tạo dự án trên [Supabase](https://supabase.com/dashboard).
2. Mở **SQL Editor**, dán toàn bộ `server/supabase.sql`, bấm **Run**. Chạy lại nhiều lần không mất dữ liệu.
3. Mở **Authentication**, phần nhà cung cấp đăng nhập, mục **Email**, tắt **Confirm email**. Dịch vụ gửi thư có sẵn của Supabase chỉ gửi 2 thư mỗi giờ và chỉ tới thành viên của dự án. Muốn bật lại thì phải gắn dịch vụ gửi thư (SMTP) riêng.
4. Lấy **Project URL** và **khóa publishable**, ghi vào `syncServer` trong `package.json` trước khi đóng gói. Bỏ trống thì ứng dụng hỏi người dùng hai giá trị này trong Cài đặt.
5. Tạo xong các tài khoản cần dùng thì tắt **Allow new users to sign up**, vì địa chỉ và khóa publishable là công khai.

Không bao giờ đưa khóa `sb_secret_…` hoặc `service_role` vào mã nguồn hay ứng dụng: ai có nó đều đọc được dữ liệu của mọi tài khoản. Ứng dụng từ chối các khóa này.

Dự án Supabase miễn phí bị tạm dừng sau một tuần không hoạt động; bật lại ở trang quản lý.

## Bật nút đăng nhập bằng Google, Microsoft

Nút tự hiện trong mọi bản cài có phần này khi nhà cung cấp được bật ở Supabase, không cần phát hành lại. Trang đăng nhập mở trong trình duyệt mặc định của máy, hoặc trong trình duyệt khác dùng gần nhất nếu WebCRM đang là mặc định, vì Google không cho đăng nhập bên trong WebCRM; mã trả về qua một cổng chỉ nghe trên 127.0.0.1 và chỉ dùng được với khóa PKCE nằm trong ứng dụng.

Google:

1. https://console.cloud.google.com/auth/overview : tạo dự án, đặt tên ứng dụng WebCRM, chọn **External**.
2. **Audience**: bấm **Publish app**. Còn ở chế độ thử thì chỉ email được liệt kê mới vào được.
3. **Clients → Create client**, loại **Web application**, ở **Authorized redirect URIs** thêm `https://<mã dự án>.supabase.co/auth/v1/callback`
4. Chép Client ID và Client Secret vào Supabase, **Authentication → Sign In / Providers → Google**, bật lên và lưu. Client Secret chỉ nhập ở đó.

Microsoft: đăng ký ứng dụng ở Microsoft Entra ID với cùng địa chỉ callback, điền vào nhà cung cấp **Azure**. Client secret có hạn dùng, hết hạn phải tạo lại. Nên thêm `xms_edov` theo tài liệu Supabase.

Supabase gộp các cách đăng nhập có cùng email vào một tài khoản, và mật khẩu đặt trước đó vẫn dùng được. Khi **Confirm email** còn tắt, ai cũng đặt được mật khẩu cho email của người khác. Vì vậy, khi mọi người đã cập nhật lên bản có nút Google, hãy tắt nhà cung cấp **Email**: ô mật khẩu tự ẩn, tài khoản và dấu trang vẫn còn. Trước khi tắt, xem danh sách người dùng và xóa tài khoản lạ. Bản Android, iPhone, iPad chưa có nút Google (tới 0.12.0), nên tắt **Email** thì người dùng điện thoại không đăng nhập được; hãy chờ tới khi điện thoại cũng có nút.

## Bật đăng nhập bằng mã gửi qua email (không bắt buộc)

Nút "Gửi mã qua email, không cần mật khẩu" tự hiện trong mọi bản cài khi bước 4 xong, không cần phát hành lại. Cần một hộp thư Gmail để gửi; nên dùng hộp thư riêng cho WebCRM vì người nhận thấy địa chỉ này.

1. Trong tài khoản Google đó: bật Xác minh 2 bước, rồi tạo mật khẩu ứng dụng ở https://myaccount.google.com/apppasswords
2. Supabase, **Authentication → SMTP**: bật **custom SMTP**, máy chủ `smtp.gmail.com`, cổng `465`, tên đăng nhập và địa chỉ gửi là email Gmail đó, mật khẩu là mật khẩu ứng dụng. Chỉ nhập ở trang Supabase, không đưa vào mã nguồn.
3. **Authentication → Email Templates**: ở cả hai mẫu **Magic Link** và **Confirm signup**, thay nội dung bằng `<p>Mã đăng nhập WebCRM của bạn: <b>{{ .Token }}</b></p>`
4. Sau cùng, khi bản WebCRM có phần nhập mã đã phát hành, mới bật lại **Confirm email**: bản 0.10.0 trở về trước không có ô nhập mã nên không tạo tài khoản được nữa. Ứng dụng coi đây là dấu hiệu máy chủ đã gửi được thư.

Sau đó ai đọc được email đều vào được tài khoản, kể cả khi quên mật khẩu. Supabase cho 30 thư mỗi giờ sau khi gắn SMTP, tăng được trong phần Rate Limits. Đổi mật khẩu Google thì mật khẩu ứng dụng mất hiệu lực, phải tạo lại.

Tài khoản tạo khi **Confirm email** còn tắt thì chưa ai kiểm tra chủ của email. Trước khi bật, hãy xem danh sách người dùng và xóa tài khoản lạ.

Không làm đăng nhập bằng mã QR: cách đó cần một máy đã đăng nhập sẵn để duyệt, không giúp được lần đầu hay khi quên mật khẩu.

## Cách gộp

- So ba bên cho từng mục: trên máy, trên máy chủ, và bản hai bên từng khớp. Tên, địa chỉ và chỗ nằm được gộp riêng.
- Hai máy cùng đổi một thứ: lần sửa sau thắng (theo đồng hồ của từng máy).
- Một máy xóa, máy kia sửa: giữ mục đã sửa. Xóa thư mục trong khi máy kia thêm vào đó: thư mục được dựng lại.
- Lần đầu đăng nhập: mục cùng địa chỉ trong cùng thư mục chỉ còn một.
- Biểu tượng website đi kèm khi máy kia chưa có.

## Mã

| Nơi | Việc |
| --- | --- |
| `shared/sync/merge.ts`, `rank.ts`, `engine.ts` | Phép gộp và một lượt đồng bộ, không phụ thuộc Electron hay SQLite. Bản điện thoại dùng lại, với `SyncStore` cho file JSON của nó ở `mobile/ui/src/library.ts` |
| `shared/sync/supabase.ts` | Đăng nhập, lấy về, gửi lên bằng HTTP |
| `electron/database/repositories/sync.ts` | Nối với SQLite; sổ ghi nhớ ở bảng `sync_state`, `sync_items` |
| `electron/main/sync-manager.ts` | Phiên đăng nhập, lịch chạy, trạng thái |
| `server/supabase.sql` | Bảng, quyền đọc theo tài khoản và hàm `webcrm_push` |

Mã đăng nhập được mã hóa bằng chuỗi khóa của hệ điều hành. Máy Ubuntu không có chuỗi khóa thì phải đăng nhập lại mỗi lần mở. Mật khẩu không được lưu.

## Giới hạn

- Chưa có nút lấy lại mật khẩu. Khi đã bật gửi mã qua email thì đăng nhập bằng mã thay cho việc này.
- Dấu trang trên máy chủ không mã hóa riêng, người quản lý dự án đọc được.
- Dấu trang tự lưu khi đang ở cửa sổ riêng tư thuộc về hồ sơ, nên cũng được đồng bộ.
- Máy khác thấy thay đổi khi quay lại cửa sổ hoặc trong vòng 5 phút, không tức thì từng giây.
- Mỗi tài khoản tối đa 20.000 mục, tính cả mục đã xóa.

## Thử

`node tests/e2e/sync.mts` dùng máy chủ giả. Đặt `WEBCRM_SYNC_URL` và `WEBCRM_SYNC_KEY` để chạy với một Supabase dùng riêng cho việc thử. Thêm `WEBCRM_SYNC_MAILBOX` để thử cả phần gửi mã.
