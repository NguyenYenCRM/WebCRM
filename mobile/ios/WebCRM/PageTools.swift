import Foundation
import WebKit

/// Mã `agent` chạy ở thế giới riêng này: nó thấy nội dung trang, còn trang không thấy nó.
let agentWorld = WKContentWorld.world(name: "webcrm")

/// Nhận tin của mã `agent`. Đứng riêng với tab vì WebKit giữ chặt đối tượng nhận tin.
final class PageLine: NSObject, WKScriptMessageHandler {
    weak var tab: WebTab?

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let text = message.body as? String else { return }
        tab?.receive(text, from: message.frameInfo)
    }
}

/// Bộ lọc quảng cáo do WebKit tự áp dụng. Lần đầu (và khi bộ lọc đổi) WebKit mất vài giây để dịch nó, sau đó đọc lại từ đĩa.
final class AdRules {
    private(set) var list: WKContentRuleList?
    private var on = false
    private var allowed = Set<String>()
    private var preparing = false
    var changed: () -> Void = {}

    func configure(on: Bool, allowed: [String]) {
        self.on = on
        self.allowed = Set(allowed)
        if on { prepare() }
        changed()
    }

    /// Trang này có được lọc không. Website trong danh sách cho phép thì gồm cả tên miền con.
    func applies(to host: String?) -> Bool {
        guard on, list != nil else { return false }
        var name = Substring((host ?? "").lowercased())
        while !name.isEmpty {
            if allowed.contains(String(name)) { return false }
            guard let dot = name.firstIndex(of: ".") else { break }
            name = name[name.index(after: dot)...]
        }
        return true
    }

    private func prepare() {
        guard list == nil, !preparing, let store = WKContentRuleListStore.default(),
              let file = Bundle.main.url(forResource: "quang-cao-ios.json", withExtension: nil, subdirectory: "dist"),
              let versionFile = Bundle.main.url(forResource: "quang-cao-ban.txt", withExtension: nil, subdirectory: "dist"),
              let version = try? String(contentsOf: versionFile, encoding: .utf8) else { return }
        preparing = true
        let name = "quang-cao-\(version.trimmingCharacters(in: .whitespacesAndNewlines))"
        store.lookUpContentRuleList(forIdentifier: name) { [weak self] found, _ in
            if let found { return self?.use(found, in: store) ?? () }
            DispatchQueue.global(qos: .utility).async {
                let rules = try? String(contentsOf: file, encoding: .utf8)
                DispatchQueue.main.async {
                    store.compileContentRuleList(forIdentifier: name, encodedContentRuleList: rules ?? "[]") { made, error in
                        if let made { self?.use(made, in: store) } else { NSLog("WebCRM: không dịch được bộ lọc quảng cáo: %@", String(describing: error)) }
                    }
                }
            }
        }
    }

    private func use(_ made: WKContentRuleList, in store: WKContentRuleListStore) {
        list = made
        changed()
        store.getAvailableContentRuleListIdentifiers { names in
            for name in names ?? [] where name != made.identifier { store.removeContentRuleList(forIdentifier: name) { _ in } }
        }
    }
}
