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
