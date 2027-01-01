import XCTest

/// Thử bản iPhone và iPad trên máy giả lập. Cần website thử (mobile/tests/site-server.mjs) ở cổng 8123 của máy Mac.
final class WebCRMUITests: XCTestCase {
    private let app = XCUIApplication()
    private let site = "localhost:8123"
    private var tablet: Bool { UIDevice.current.userInterfaceIdiom == .pad }

    /// Máy Mac của GitHub có lúc quá tải nặng, một trang nhỏ cũng mất hơn 30 giây mới hiện. Đủ điều kiện thì đi tiếp ngay, nên chờ lâu không làm bài thử chậm đi.
    private static let patience: TimeInterval = 90

    override func setUp() {
        continueAfterFailure = false
        app.launch()
        // Lần mở đầu tiên trên máy giả lập vừa khởi động có khi mất gần một phút.
        if !address.waitForExistence(timeout: 120) { shot("hong-mo"); XCTFail("Giao diện không hiện. \(state)") }
    }

    private var address: XCUIElement { app.textFields["Địa chỉ hoặc từ khóa"] }

    private func shot(_ name: String) {
        guard let folder = ProcessInfo.processInfo.environment["WEBCRM_SHOTS"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(folder)/\(tablet ? "ipad" : "iphone")-\(name).png"))
    }

    /// Những gì đang hiện, để đọc được trong nhật ký khi một bước hỏng.
    private var state: String {
        let buttons = app.buttons.allElementsBoundByIndex.prefix(25).map(\.label).joined(separator: " | ")
        let texts = app.staticTexts.allElementsBoundByIndex.prefix(25).map(\.label).joined(separator: " | ")
        return "Địa chỉ: \(address.exists ? "\(address.value ?? "") \(address.frame)" : "không có"); bàn phím: \(app.keyboards.count); nút: \(buttons); chữ: \(texts)".replacingOccurrences(of: "\n", with: " ")
    }

    /// Máy chạm được chỉ vài phần nghìn giây sau khi chữ hiện ra, lúc WebKit còn bỏ qua cú chạm vì trang vừa nạp. Người thật không nhanh như vậy.
    private func settle() { usleep(800_000) }

    private func open(_ text: String) {
        settle()
        address.tap()
        if !app.buttons["Hủy"].waitForExistence(timeout: Self.patience) { XCTFail("Chạm thanh địa chỉ không ăn. \(state)") }
        address.typeText(text + "\n")
    }

    private func wait(_ text: String, _ timeout: TimeInterval = WebCRMUITests.patience, file: StaticString = #filePath, line: UInt = #line) {
        let found = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch.waitForExistence(timeout: timeout)
        if !found { shot("hong-\(line)") }
        if !found { XCTFail("Không thấy: \(text). \(state)", file: file, line: line) }
    }

    private func press(_ label: String, file: StaticString = #filePath, line: UInt = #line) {
        let button = app.buttons[label].firstMatch
        if !button.waitForExistence(timeout: Self.patience) { shot("hong-\(line)"); XCTFail("Không thấy nút \(label)", file: file, line: line) }
        settle()
        button.tap()
    }

    func test1TrangChu() {
        wait("Giáo hội")
        wait("giờ trước")
        sleep(4)
        shot("1-trang-chu")
    }

    func test2DuyetWeb() {
        open("\(site)/ung-dung")
        wait("cầu nối: undefined,undefined")
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'LỘ'")).firstMatch.exists)
        open("\(site)/a")
        wait("Bình an cho các con.")
        shot("2-trang-web")
        settle()
        app.links["Sang trang B"].tap()
        wait("Nội dung trang B")
        press("Quay lại")
        wait("Bình an cho các con.")
        press("Hiện hộp thoại")
        XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout: Self.patience))
        app.alerts.buttons["OK"].tap()
        settle()
        app.links["Mở B ở tab mới"].tap()
        wait("Nội dung trang B")
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label ENDSWITH 'tab đang mở' AND NOT label BEGINSWITH '1 '")).firstMatch.exists)
        press("Lưu dấu trang")
        wait("Sửa dấu trang")
        press("Quay lại")
        wait("Bình an cho các con.")
    }

    func test3TaiFile() {
        open("\(site)/a")
        wait("Bình an cho các con.")
        settle()
        app.links["Tải file thử"].tap()
        press("Menu")
        press("Tải xuống")
        wait("Đã xong")
        shot("3-tai-xuong")
    }

    func test4RiengTu() {
        open("\(site)/cookie")
        wait("cookie")
        press("Tải lại")
        wait("Đã có cookie")
        for _ in 1...2 {
            press("Menu")
            press("Tab riêng tư")
            wait("WebCRM không ghi lịch sử")
            shot("4-rieng-tu")
            open("\(site)/cookie")
            wait("Chưa có cookie")
            app.buttons.matching(NSPredicate(format: "label ENDSWITH 'tab đang mở'")).firstMatch.tap()
            wait("Riêng tư (1)")
            shot("5-danh-sach-tab")
            app.buttons.matching(NSPredicate(format: "label == 'Đóng tab Chưa có cookie'")).allElementsBoundByIndex.last!.tap()
            sleep(1)
            if app.buttons["Đóng"].exists { press("Đóng") }
        }
    }

    func test5MoLai() {
        open("\(site)/b")
        wait("Nội dung trang B")
        sleep(2)
        app.terminate()
        app.launch()
        wait("Nội dung trang B")
        press("Menu")
        shot("6-menu")
        press("Lịch sử")
        wait("Hôm nay")
        shot("7-lich-su")
        press("Đóng")
        open("khong-co-trang-nay-webcrm.vn")
        wait("Không tìm thấy website này")
    }

    func test7ChanTrangXau() {
        open("\(site)/a")
        wait("Bình an cho các con.")
        settle()
        app.links["Sang trang xấu"].tap()
        wait("Trang này đã bị chặn")
        shot("10-trang-bi-chan")
        press("Quay lại")
        wait("Bình an cho các con.")
        open("pornhub.com")
        wait("Trang này đã bị chặn")
        press("Quay lại")
        wait("Bình an cho các con.")
    }

    private func see(_ text: String) -> Bool { app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch.exists }

    func test80ChanQuangCao() {
        // Lần đầu WebKit phải dịch bộ lọc, nên tải lại tới khi bộ lọc có hiệu lực.
        open("\(site)/quang-cao")
        wait("File quảng cáo")
        let end = Date().addingTimeInterval(240)
        while !see("File quảng cáo bị chặn"), Date() < end {
            press("Tải lại")
            sleep(5)
        }
        wait("File quảng cáo bị chặn", 5)
        XCTAssertFalse(see("Hộp quảng cáo"))
        shot("11-chan-quang-cao")
        press("Menu")
        // iOS coi nút có hai trạng thái là một công tắc, không nằm trong `buttons`.
        let shield = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Đang chặn quảng cáo'")).firstMatch
        if !shield.waitForExistence(timeout: Self.patience) { shot("hong-khien"); XCTFail("Không thấy mục chặn quảng cáo. \(state)") }
        settle()
        shield.tap()
        wait("File quảng cáo đã tải")
        wait("Hộp quảng cáo")
    }

    func test81MatKhau() {
        open("\(site)/dang-nhap")
        wait("Đăng nhập")
        settle()
        app.textFields["Tên"].tap()
        app.textFields["Tên"].typeText("an")
        app.secureTextFields["Mật khẩu"].tap()
        app.secureTextFields["Mật khẩu"].typeText("HoaBinh2027\n")
        wait("Chào mừng bạn đã vào")
        XCTAssertTrue(app.buttons["Không bao giờ"].waitForExistence(timeout: Self.patience), state)
        shot("12-luu-mat-khau")
        press("Lưu")
        sleep(3)
        app.terminate()
        app.launch()
        open("\(site)/dang-nhap")
        let name = app.textFields["Tên"]
        XCTAssertTrue(name.waitForExistence(timeout: Self.patience))
        expectation(for: NSPredicate(format: "value == 'an'"), evaluatedWith: name)
        waitForExpectations(timeout: Self.patience) { if $0 != nil { self.shot("hong-dien") } }
    }

    func test82DichTrang() {
        open("\(site)/tieng-anh")
        wait("Pope Leo")
        press("Dịch sang tiếng Việt")
        wait("hòa bình", 300)
        shot("13-dich-trang")
        press("Xem bản gốc")
        wait("Pope Leo")
    }

    func test83TroLyAi() {
        press("Menu")
        press("Trợ lý AI")
        press("Chọn dịch vụ AI")
        let key = app.secureTextFields["Khóa API"]
        XCTAssertTrue(key.waitForExistence(timeout: Self.patience), state)
        key.tap()
        key.typeText("khoa-thu-khong-dung")
        press("Lưu khóa")
        wait("Khóa không đúng")
        shot("14-tro-ly-ai")
    }

    func test84DnsBaoMat() {
        open("\(site)/b")
        wait("Nội dung trang B")
        press("Menu")
        press("Cài đặt")
        let choice = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Trang bị mạng chặn tên' AND value != nil")).firstMatch
        XCTAssertTrue(choice.waitForExistence(timeout: Self.patience), state)
        // Đưa mục này vào giữa màn hình, chờ trang cuộn dừng hẳn rồi mới chạm.
        for _ in 0..<8 where !choice.isHittable || choice.frame.midY > app.frame.height * 0.75 { app.swipeUp(velocity: .slow) }
        let always = app.buttons["Luôn dùng DNS bảo mật"].firstMatch
        for _ in 0..<3 where !always.exists {
            sleep(2)
            choice.coordinate(withNormalizedOffset: CGVector(dx: 0.85, dy: 0.5)).tap()
            _ = always.waitForExistence(timeout: 10)
        }
        if !always.exists { shot("hong-dns"); XCTFail("Danh sách chọn DNS không mở: \(choice.frame). \(state)") }
        press("Luôn dùng DNS bảo mật")
        press("Đóng")
        open("example.com")
        wait("Example Domain")
        open("\(site)/a")
        wait("Bình an cho các con.")
        shot("15-dns")
    }

    func test6WebsiteThat() {
        open("vi.wikipedia.org")
        wait("Wikipedia")
        sleep(4)
        shot("8-wikipedia")
        press("Menu")
        press("Cài đặt")
        wait("Công cụ tìm kiếm")
        shot("9-cai-dat")
    }
}
