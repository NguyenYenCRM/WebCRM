import UIKit
import UniformTypeIdentifiers
import WebKit

/// Một màn hình duy nhất: giao diện (HTML trong ứng dụng) phủ kín, các khung web nằm đè lên đúng vùng giao diện chừa ra.
/// Chỉ khung giao diện có cầu nối `webcrm`; website không gọi được gì của ứng dụng.
final class BrowserController: UIViewController {
    private var ui: WKWebView!
    private let pages = UIView()
    private lazy var tabs = TabManager(controller: self, container: pages)
    private let store = FileStore()
    private(set) lazy var safety = Safety()
    let ads = AdRules()
    let dns = SecureDns()
    private var wantsSecureDns = false
    private let requests = Requests()
    private var darkInterface = false
    private var keyboardHeight: CGFloat = 0

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(InterfaceFiles(), forURLScheme: "webcrm")
        // Giao diện không cần cookie hay bộ nhớ của website.
        configuration.websiteDataStore = .nonPersistent()
        configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "webcrm")
        ui = WKWebView(frame: view.bounds, configuration: configuration)
        ui.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        ui.navigationDelegate = self
        ui.scrollView.isScrollEnabled = false
        ui.scrollView.contentInsetAdjustmentBehavior = .never
        ui.scrollView.delegate = self
        ui.isOpaque = false
        ui.backgroundColor = .clear
        #if DEBUG
        if #available(iOS 16.4, *) { ui.isInspectable = true }
        #endif
        view.addSubview(ui)
        view.addSubview(pages)
        pages.clipsToBounds = true
        pages.isHidden = true
        ads.changed = { [weak self] in self?.tabs.applyAds() }
        NotificationCenter.default.addObserver(self, selector: #selector(becameActive), name: UIApplication.didBecomeActiveNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(cameBack), name: UIApplication.willEnterForegroundNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardChanged), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        ui.load(URLRequest(url: URL(string: "webcrm://ui/index.html")!))
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { darkInterface ? .lightContent : .darkContent }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        emit("insets", ["insets": insets])
    }

    @objc private func becameActive() { emit("resume") }
    /// iOS thu lại các cổng mạng khi ứng dụng nằm nền, nên mở cổng mới.
    @objc private func cameBack() {
        if wantsSecureDns { dns.set(true, stores: tabs.stores) { _ in } }
    }

    /// Bàn phím mở cho trang web thì khung web tự xử lý; mở cho giao diện thì giao diện thu lại phía trên bàn phím.
    @objc private func keyboardChanged(_ note: Notification) {
        guard let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
        let local = view.convert(frame, from: nil)
        keyboardHeight = pages.isHidden ? max(0, view.bounds.maxY - local.minY) : 0
        emit("insets", ["insets": insets])
    }

    private var insets: [String: Any] {
        let area = view.safeAreaInsets
        let open = keyboardHeight > area.bottom
        return ["top": area.top, "left": area.left, "right": area.right, "bottom": open ? keyboardHeight : area.bottom, "keyboard": open]
    }

    // MARK: Cầu nối

    func emit(_ type: String, _ fields: [String: Any] = [:]) {
        var event = fields
        event["type"] = type
        guard let data = try? JSONSerialization.data(withJSONObject: event), let json = String(data: data, encoding: .utf8) else { return }
        ui?.evaluateJavaScript("window.webcrmEvent && window.webcrmEvent(\(json))")
    }

    func toast(_ text: String) { emit("toast", ["text": text]) }

    private func call(_ method: String, _ args: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        let id = args["id"] as? String ?? ""
        let tab = tabs[id]
        func text(_ name: String) -> String { args[name] as? String ?? "" }
        func flag(_ name: String) -> Bool { args[name] as? Bool ?? false }
        func number(_ name: String) -> CGFloat { CGFloat((args[name] as? NSNumber)?.doubleValue ?? 0) }
        switch method {
        case "ready":
            tabs.closeAll()
            if store.isEmpty { Secrets.removeAll() }
            return reply([
                "platform": "ios", "privateTabs": true, "insets": insets, "systemDark": NSNull(), "launchUrl": NSNull(),
                "state": store.read("state") ?? NSNull(), "history": store.read("history") ?? NSNull(), "library": store.read("library") ?? NSNull()
            ] as [String: Any], nil)
        case "save": return store.write(text("name"), text("text")) { reply(NSNull(), $0) }
        case "request":
            return requests.send(args, lines: { [weak self] in self?.emit("lines", ["id": id, "text": $0]) }, done: { reply($0, $1) })
        case "requestCancel": requests.cancel(id)
        case "fileFetch":
            return requests.fetch(id, text("url"), name: text("name"), limit: Int64(number("limit")),
                                  progress: { [weak self] in self?.emit("received", ["id": id, "received": $0, "total": $1]) }, done: { $0 == nil ? reply(NSNull(), nil) : reply(nil, $0) })
        case "fileList": return reply(Requests.list(), nil)
        case "fileDelete": if let file = Requests.model(text("name")) { try? FileManager.default.removeItem(at: file) }
        case "secretRead":
            do { return reply(try Secrets.read(text("name")) ?? NSNull(), nil) } catch { return reply(nil, error.localizedDescription) }
        case "secretWrite":
            do { try Secrets.write(text("name"), args["text"] as? String) } catch { return reply(nil, error.localizedDescription) }
        case "pageScripts": tabs.useScripts(agent: text("agent"), page: text("page"))
        case "pagePost": tab?.post(text("text"), to: text("doc"))
        case "ads": ads.configure(on: flag("on"), allowed: args["allowed"] as? [String] ?? [])
        case "autofill": break
        case "authenticate": return Secrets.unlock(text("reason")) { reply($0, nil) }
        case "lookup": return lookup(text("host")) { reply($0, nil) }
        case "dns":
            let on = flag("on")
            return dns.set(on, stores: tabs.stores) { [weak self] worked in
                self?.wantsSecureDns = on && worked
                reply(worked, nil)
            }
        case "fetchText": return fetchText(text("url"), limit: Int(number("limit"))) { reply($0, $1) }
        case "clearData": return clearData(cookies: flag("cookies"), cache: flag("cache")) { reply(NSNull(), nil) }
        case "layout": pages.frame = CGRect(x: number("x"), y: number("y"), width: number("width"), height: number("height"))
        case "theme": applyTheme(text("mode"), dark: flag("dark"))
        case "tabOpen": tabs.open(id, url: text("url"), isPrivate: flag("private"), desktop: flag("desktop"), zoom: number("zoom"))
        case "tabLoad": tab?.load(text("url"))
        case "tabShow":
            let shown = args["id"] as? String
            pages.isHidden = shown == nil
            tabs.show(shown)
        case "tabClose": tabs.close(id)
        case "tabBack": tab?.back()
        case "tabAccept": tab?.accept()
        case "safety":
            safety.configure(args)
            safety.update(from: text("source"))
        case "tabForward": tab?.web.goForward()
        case "tabReload": tab?.reload()
        case "tabStop": tab?.web.stopLoading()
        case "tabDesktop": tab?.setDesktop(flag("on"))
        case "zoom": tabs.setZoom(number("value"))
        case "find": tab.map(find)
        case "findNext", "findStop": break
        case "print": tab.map(printPage)
        case "share":
            guard let url = URL(string: text("url")) else { break }
            present(sharing: [url])
        case "copy":
            guard flag("secret") else { UIPasteboard.general.string = text("text"); break }
            // Mật khẩu không sang máy khác qua Handoff và tự mất sau một phút.
            UIPasteboard.general.setItems([[UTType.utf8PlainText.identifier: text("text")]], options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(60)])
        case "exportFile": exportFile(named: text("name"), text("text"))
        case "downloadOpen": tabs.downloads.open(id)
        case "downloadCancel": tabs.downloads.cancel(id)
        case "downloadCheck": tabs.downloads.check(args["ids"] as? [String] ?? [])
        case "minimize": break
        default: return reply(nil, "Không có lệnh \(method)")
        }
        reply(NSNull(), nil)
    }

    // MARK: Việc nhờ hệ điều hành

    private func applyTheme(_ mode: String, dark: Bool) {
        darkInterface = dark
        setNeedsStatusBarAppearanceUpdate()
        view.window?.overrideUserInterfaceStyle = mode == "dark" ? .dark : mode == "light" ? .light : .unspecified
    }

    private func clearData(cookies: Bool, cache: Bool, done: @escaping () -> Void) {
        let caches: Set<String> = [WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeMemoryCache, WKWebsiteDataTypeOfflineWebApplicationCache]
        var types = Set<String>()
        if cache { types.formUnion(caches) }
        if cookies { types.formUnion(WKWebsiteDataStore.allWebsiteDataTypes().subtracting(caches)) }
        WKWebsiteDataStore.default().removeData(ofTypes: types, modifiedSince: .distantPast, completionHandler: done)
    }

    private func find(in tab: WebTab) {
        if #available(iOS 16.0, *) {
            tab.web.isFindInteractionEnabled = true
            tab.web.findInteraction?.presentFindNavigator(showingReplace: false)
        } else {
            toast("Tìm trong trang cần iOS 16 trở lên.")
        }
    }

    private func printPage(_ tab: WebTab) {
        let job = UIPrintInteractionController.shared
        let info = UIPrintInfo.printInfo()
        info.jobName = tab.web.title ?? "WebCRM"
        job.printInfo = info
        job.printFormatter = tab.web.viewPrintFormatter()
        if traitCollection.userInterfaceIdiom == .pad {
            job.present(from: CGRect(x: view.bounds.midX, y: view.safeAreaInsets.top + 60, width: 1, height: 1), in: view, animated: true)
        } else {
            job.present(animated: true)
        }
    }

    func present(sharing items: [Any]) {
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.safeAreaInsets.top + 60, width: 1, height: 1)
        present(sheet, animated: true)
    }

    private func exportFile(named name: String, _ text: String) {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent((name as NSString).lastPathComponent)
        do {
            try text.write(to: file, atomically: true, encoding: .utf8)
            present(UIDocumentPickerViewController(forExporting: [file], asCopy: true), animated: true)
        } catch {
            toast("Không ghi được file.")
        }
    }

    func confirm(_ message: String, yes: String, done: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Hủy", style: .cancel) { _ in done(false) })
        alert.addAction(UIAlertAction(title: yes, style: .default) { _ in done(true) })
        presentAlert(alert) { done(false) }
    }

    /// Không hiện được (đang có hộp thoại khác) thì vẫn phải trả lời, nếu không trang web sẽ treo.
    func presentAlert(_ alert: UIAlertController, otherwise: () -> Void) {
        guard presentedViewController == nil, view.window != nil else { return otherwise() }
        present(alert, animated: true)
    }
}

extension BrowserController: WKScriptMessageHandlerWithReply {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.webView === ui, message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.protocol == "webcrm",
              let body = message.body as? [String: Any], let method = body["method"] as? String else { return replyHandler(nil, "Bị từ chối") }
        call(method, body["args"] as? [String: Any] ?? [:], replyHandler)
    }
}

extension BrowserController: WKNavigationDelegate, UIScrollViewDelegate {
    /// Khung giao diện chỉ được mở chính giao diện.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.scheme == "webcrm" ? .allow : .cancel)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    /// iOS tự đẩy khung lên khi bàn phím mở; giao diện đã tự chừa chỗ nên giữ nguyên vị trí.
    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        if scrollView.contentOffset != .zero { scrollView.contentOffset = .zero }
    }
}
