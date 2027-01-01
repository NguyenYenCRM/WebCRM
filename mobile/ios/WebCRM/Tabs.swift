import UIKit
import WebKit

/// Các khung web. Tab riêng tư dùng một kho dữ liệu nằm trong bộ nhớ, mất hẳn khi tab riêng tư cuối cùng đóng.
final class TabManager {
    unowned let controller: BrowserController
    let downloads: Downloads
    private let container: UIView
    private var tabs: [String: WebTab] = [:]
    private var shown: String?
    private var privateStore: WKWebsiteDataStore?
    private(set) var zoom: CGFloat = 1
    private(set) var scripts: [WKUserScript] = []
    var stores: [WKWebsiteDataStore] { [.default()] + (privateStore.map { [$0] } ?? []) }

    init(controller: BrowserController, container: UIView) {
        self.controller = controller
        self.container = container
        downloads = Downloads(controller: controller)
    }

    subscript(id: String) -> WebTab? { tabs[id] }

    func open(_ id: String, url: String, isPrivate: Bool, desktop: Bool, zoom: CGFloat) {
        self.zoom = zoom / 100
        guard tabs[id] == nil else { return }
        let configuration = WKWebViewConfiguration()
        if isPrivate {
            let store = privateStore ?? .nonPersistent()
            if privateStore == nil { controller.dns.apply(to: store) }
            privateStore = store
            configuration.websiteDataStore = store
        }
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = .audio
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        if #available(iOS 15.4, *) { configuration.preferences.isElementFullscreenEnabled = true }
        let system = ProcessInfo.processInfo.operatingSystemVersion
        configuration.applicationNameForUserAgent = "Version/\(system.majorVersion).\(system.minorVersion) Mobile/15E148 Safari/604.1"
        add(WebTab(manager: self, id: id, configuration: configuration, isPrivate: isPrivate, desktop: desktop)).load(url)
    }

    @discardableResult private func add(_ tab: WebTab) -> WebTab {
        tabs[tab.id] = tab
        tab.web.frame = container.bounds
        tab.web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        tab.web.isHidden = tab.id != shown
        container.addSubview(tab.web)
        return tab
    }

    /// Trang mở cửa sổ mới: iOS bắt buộc dùng đúng cấu hình nó đưa, nên tab mới cùng loại với tab đã mở nó.
    func openPopup(from opener: WebTab, configuration: WKWebViewConfiguration) -> WKWebView {
        let tab = add(WebTab(manager: self, id: "n\(UUID().uuidString)", configuration: configuration, isPrivate: opener.isPrivate, desktop: opener.desktop, popup: true))
        controller.emit("opened", ["id": tab.id, "opener": opener.id, "private": tab.isPrivate, "url": "about:blank", "background": false])
        return tab.web
    }

    func show(_ id: String?) {
        shown = id
        for tab in tabs.values { tab.web.isHidden = tab.id != id }
    }

    func useScripts(agent: String, page: String) {
        scripts = []
        if !agent.isEmpty { scripts.append(WKUserScript(source: agent, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: agentWorld)) }
        if !page.isEmpty { scripts.append(WKUserScript(source: page, injectionTime: .atDocumentStart, forMainFrameOnly: false, in: .page)) }
        tabs.values.forEach { $0.applyScripts() }
    }

    func applyAds() { tabs.values.forEach { $0.applyAds(for: $0.web.url?.host) } }

    func setZoom(_ percent: CGFloat) {
        zoom = percent / 100
        tabs.values.forEach { $0.web.pageZoom = zoom }
    }

    func close(_ id: String) {
        guard let tab = tabs.removeValue(forKey: id) else { return }
        tab.web.stopLoading()
        tab.web.removeFromSuperview()
        if !tabs.values.contains(where: \.isPrivate) { privateStore = nil }
    }

    func closeAll() { tabs.keys.forEach(close) }

    func crashed(_ tab: WebTab) {
        close(tab.id)
        controller.emit("crashed", ["id": tab.id])
    }
}

final class WebTab: NSObject {
    let id: String
    let isPrivate: Bool
    let web: WKWebView
    private(set) var desktop: Bool
    private let popup: Bool
    private unowned let manager: TabManager
    private var controller: BrowserController { manager.controller }
    private var watchers: [NSKeyValueObservation] = []
    private var failure: (url: String, code: String, message: String)?
    private var lastEvent: NSDictionary?
    private let content = WKUserContentController()
    private var filtered = false
    /// Số hiệu của trang đang mở, do mã `agent` của nó tự đặt.
    private var page = ""

    init(manager: TabManager, id: String, configuration: WKWebViewConfiguration, isPrivate: Bool, desktop: Bool, popup: Bool = false) {
        self.manager = manager
        self.id = id
        self.isPrivate = isPrivate
        self.desktop = desktop
        self.popup = popup
        // Mỗi tab có bộ lọc và đường dây riêng, kể cả tab con được WebKit đưa sẵn cấu hình của tab mẹ.
        configuration.userContentController = content
        let line = PageLine()
        content.add(line, contentWorld: agentWorld, name: "webcrmPage")
        web = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        line.tab = self
        applyScripts()
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.pageZoom = manager.zoom
        web.scrollView.contentInsetAdjustmentBehavior = .never
        #if DEBUG
        if #available(iOS 16.4, *) { web.isInspectable = true }
        #endif
        func watch<Value>(_ path: KeyPath<WKWebView, Value>) { watchers.append(web.observe(path) { [weak self] _, _ in self?.sync() }) }
        watch(\.url)
        watch(\.title)
        watch(\.isLoading)
        watch(\.estimatedProgress)
        watch(\.canGoBack)
        watch(\.canGoForward)
    }

    /// Áp dụng từ trang mở sau đó.
    func applyScripts() {
        content.removeAllUserScripts()
        manager.scripts.forEach(content.addUserScript)
    }

    func applyAds(for host: String?) {
        guard let list = controller.ads.list else { return }
        let wanted = controller.ads.applies(to: host)
        guard wanted != filtered else { return }
        filtered = wanted
        if wanted { content.add(list) } else { content.remove(list) }
    }

    func receive(_ text: String, from frame: WKFrameInfo) {
        guard let body = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any], let doc = body["doc"] as? String else { return }
        let place = frame.securityOrigin
        let origin = "\(place.protocol)://\(place.host)\(place.port == 0 ? "" : ":\(place.port)")"
        page = doc
        let url = web.url.flatMap { $0.host == place.host ? $0.absoluteString : nil } ?? origin
        controller.emit("page", ["id": id, "doc": doc, "origin": origin, "url": url, "text": text])
    }

    func post(_ text: String, to doc: String) {
        guard doc == page else { return }
        web.callAsyncJavaScript("globalThis.webcrmReceive && globalThis.webcrmReceive(text)", arguments: ["text": text], in: nil, in: agentWorld, completionHandler: nil)
    }

    func load(_ text: String) {
        guard let url = URL(string: text) else { return }
        failure = nil
        web.load(URLRequest(url: url))
    }

    /// Trang bị chặn không được tải; trang đang xem còn nguyên bên dưới để quay lại.
    private func block(_ url: URL, _ category: String) {
        failure = (url.absoluteString, "BLOCKED_\(category)", "")
        sync()
    }

    /// Đang che một trang tốt: Quay lại chỉ cần bỏ trang cảnh báo đi.
    private var covers: Bool {
        guard failure?.code.hasPrefix("BLOCKED_") == true, let page = web.backForwardList.currentItem?.url else { return false }
        return controller.safety.check(page) == nil
    }

    func back() {
        guard covers else {
            web.goBack()
            return
        }
        failure = nil
        sync()
    }

    /// Người dùng đã đọc cảnh báo và vẫn muốn mở. Chỉ dùng được cho trang nguy hiểm.
    func accept() {
        guard let failed = failure, failed.code == "BLOCKED_danger", let url = URL(string: failed.url) else { return }
        controller.safety.accept(url)
        load(failed.url)
    }

    func reload() {
        if let failed = failure { return load(failed.url) }
        web.reload()
    }

    func setDesktop(_ on: Bool) {
        desktop = on
        if let url = failure.flatMap({ URL(string: $0.url) }) ?? web.url { load(url.absoluteString) }
    }

    private func sync() {
        let event: [String: Any] = [
            "id": id, "url": failure?.url ?? web.url?.absoluteString ?? "", "title": failure == nil ? web.title ?? "" : "",
            "loading": failure == nil && web.isLoading, "progress": Int(web.estimatedProgress * 100), "back": covers || web.canGoBack, "forward": web.canGoForward,
            "error": failure.map { ["code": $0.code, "message": $0.message] as Any } ?? NSNull()
        ]
        guard lastEvent?.isEqual(to: event) != true else { return }
        lastEvent = event as NSDictionary
        controller.emit("tab", event)
    }

    private func fail(_ error: Error) {
        let problem = error as NSError
        // -999: người dùng bấm dừng hoặc trang tự chuyển hướng. 102: trang chuyển thành file tải về.
        if problem.code == NSURLErrorCancelled || problem.domain == "WebKitErrorDomain" && problem.code == 102 { return sync() }
        let url = problem.userInfo[NSURLErrorFailingURLStringErrorKey] as? String ?? web.url?.absoluteString ?? ""
        failure = (url, String(problem.code), Self.explain(problem))
        sync()
    }

    private static func explain(_ error: NSError) -> String {
        switch error.code {
        case NSURLErrorNotConnectedToInternet, NSURLErrorDataNotAllowed: return "Máy đang không có mạng."
        case NSURLErrorCannotFindHost, NSURLErrorDNSLookupFailed: return "Không tìm thấy website này. Hãy kiểm tra địa chỉ và kết nối mạng."
        case NSURLErrorCannotConnectToHost, NSURLErrorNetworkConnectionLost: return "Không kết nối được tới website. Hãy kiểm tra mạng rồi thử lại."
        case NSURLErrorTimedOut: return "Website trả lời quá lâu."
        case NSURLErrorSecureConnectionFailed, NSURLErrorServerCertificateHasBadDate, NSURLErrorServerCertificateUntrusted, NSURLErrorServerCertificateHasUnknownRoot, NSURLErrorServerCertificateNotYetValid:
            return "Chứng chỉ bảo mật của website không hợp lệ, nên WebCRM không mở để bảo vệ bạn."
        default: return error.localizedDescription
        }
    }

    /// Tab chỉ được mở ra để tải file thì đóng luôn.
    private func closeIfEmpty() {
        if popup, web.backForwardList.currentItem == nil { controller.emit("closed", ["id": id]) }
    }
}

extension WebTab: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, preferences: WKWebpagePreferences, decisionHandler: @escaping (WKNavigationActionPolicy, WKWebpagePreferences) -> Void) {
        preferences.preferredContentMode = desktop ? .desktop : .recommended
        guard let url = action.request.url, let scheme = url.scheme?.lowercased() else { return decisionHandler(.cancel, preferences) }
        // targetFrame trống là tab mới: tab đó sẽ tự hỏi lại và hiện trang cảnh báo của nó. Khung nhúng bị chặn thì để trống.
        if let frame = action.targetFrame, let category = controller.safety.check(url) {
            decisionHandler(.cancel, preferences)
            if frame.isMainFrame { block(url, category) }
            return
        }
        if action.shouldPerformDownload { return decisionHandler(.download, preferences) }
        if ["http", "https", "about", "blob", "data"].contains(scheme) {
            if action.targetFrame?.isMainFrame == true {
                failure = nil
                applyAds(for: url.host)
            }
            return decisionHandler(.allow, preferences)
        }
        decisionHandler(.cancel, preferences)
        let tapped = action.navigationType == .linkActivated || action.navigationType == .other && action.sourceFrame.isMainFrame
        guard tapped, !["file", "javascript", "webcrm"].contains(scheme) else { return }
        // Liên kết gọi điện, email hay ứng dụng khác: luôn hỏi trước khi rời WebCRM.
        controller.confirm("Trang này muốn mở một ứng dụng khác. Bạn có đồng ý không?", yes: "Mở") { [weak self] yes in
            guard yes else { return }
            UIApplication.shared.open(url) { if !$0 { self?.controller.toast("Máy chưa có ứng dụng mở được liên kết này.") } }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let disposition = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased() ?? ""
        decisionHandler(!response.canShowMIMEType || disposition.hasPrefix("attachment") ? .download : .allow)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        manager.downloads.watch(download)
        closeIfEmpty()
    }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        manager.downloads.watch(download)
        closeIfEmpty()
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { fail(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { fail(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { manager.crashed(self) }
}

extension WebTab: WKUIDelegate {
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        manager.openPopup(from: self, configuration: configuration)
    }

    func webViewDidClose(_ webView: WKWebView) { controller.emit("closed", ["id": id]) }

    private func dialog(_ message: String, _ frame: WKFrameInfo) -> UIAlertController {
        UIAlertController(title: frame.securityOrigin.host, message: String(message.prefix(2000)), preferredStyle: .alert)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = dialog(message, frame)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        controller.presentAlert(alert, otherwise: completionHandler)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = dialog(message, frame)
        alert.addAction(UIAlertAction(title: "Hủy", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        controller.presentAlert(alert) { completionHandler(false) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = dialog(prompt, frame)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "Hủy", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak alert] _ in completionHandler(alert?.textFields?.first?.text ?? "") })
        controller.presentAlert(alert) { completionHandler(nil) }
    }

    /// Nhấn giữ liên kết.
    func webView(_ webView: WKWebView, contextMenuConfigurationForElement element: WKContextMenuElementInfo, completionHandler: @escaping (UIContextMenuConfiguration?) -> Void) {
        guard let link = element.linkURL, ["http", "https"].contains(link.scheme?.lowercased() ?? "") else { return completionHandler(nil) }
        completionHandler(UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] _ in
            guard let self else { return nil }
            return UIMenu(title: link.absoluteString, children: [
                UIAction(title: "Mở trong tab mới", image: UIImage(systemName: "plus.square.on.square")) { _ in self.controller.emit("link", ["url": link.absoluteString, "opener": self.id]) },
                UIAction(title: "Sao chép liên kết", image: UIImage(systemName: "doc.on.doc")) { _ in UIPasteboard.general.url = link },
                UIAction(title: "Chia sẻ liên kết", image: UIImage(systemName: "square.and.arrow.up")) { _ in self.controller.present(sharing: [link]) }
            ])
        })
    }
}
