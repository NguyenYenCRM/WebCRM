import Foundation
import WebKit

/// Phục vụ các file giao diện nằm trong ứng dụng qua `webcrm://ui/`.
final class InterfaceFiles: NSObject, WKURLSchemeHandler {
    private static let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "svg": "image/svg+xml", "wasm": "application/wasm"]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!
        let name = url.lastPathComponent
        // Bộ ngôn ngữ đã tải về nằm ngoài ứng dụng.
        let model = url.path.hasPrefix("/models/")
        guard url.host == "ui", let type = model ? "application/octet-stream" : Self.types[url.pathExtension],
              let file = model ? Requests.model(name) : Bundle.main.url(forResource: name, withExtension: nil, subdirectory: "dist"),
              let data = try? Data(contentsOf: file, options: .mappedIfSafe),
              let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": type, "Content-Length": String(data.count)]) else {
            return task.didFailWithError(URLError(.fileDoesNotExist))
        }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

/// Dữ liệu của giao diện. Ghi trọn vẹn rồi mới thay file cũ, nên tắt máy giữa chừng cũng không mất.
final class FileStore {
    private let queue = DispatchQueue(label: "webcrm.store")
    private let folder: URL = {
        let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("WebCRM", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }()

    /// Chưa lưu gì: ứng dụng vừa được cài.
    var isEmpty: Bool { !FileManager.default.fileExists(atPath: folder.appendingPathComponent("state.json").path) }

    func read(_ name: String) -> String? {
        queue.sync { try? String(contentsOf: folder.appendingPathComponent("\(name).json"), encoding: .utf8) }
    }

    func write(_ name: String, _ text: String, done: @escaping (String?) -> Void) {
        guard ["state", "history", "library"].contains(name) else { return done("Tên file không hợp lệ") }
        let file = folder.appendingPathComponent("\(name).json")
        queue.async {
            var problem: String?
            do {
                try Data(text.utf8).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            } catch {
                problem = error.localizedDescription
            }
            DispatchQueue.main.async { done(problem) }
        }
    }
}

/// Session riêng: tin tức, gợi ý và cập nhật không dùng chung cookie với các tab.
private let session: URLSession = {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.httpShouldSetCookies = false
    configuration.httpCookieAcceptPolicy = .never
    configuration.timeoutIntervalForRequest = 8
    configuration.timeoutIntervalForResource = 20
    configuration.httpAdditionalHeaders = [
        "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
        "Accept-Language": "vi,en;q=0.8"
    ]
    return URLSession(configuration: configuration)
}()

/// Tải chữ cho giao diện (RSS, gợi ý tìm kiếm, bản cập nhật).
func fetchText(_ address: String, limit: Int, done: @escaping ([String: Any]?, String?) -> Void) {
    guard let url = URL(string: address), url.scheme == "https" else { return done(nil, "Chỉ nhận địa chỉ https") }
    session.dataTask(with: url) { data, response, error in
        DispatchQueue.main.async {
            guard let status = (response as? HTTPURLResponse)?.statusCode else { return done(nil, error?.localizedDescription ?? "Không có trả lời") }
            done(["ok": (200..<300).contains(status), "status": status, "text": String(decoding: (data ?? Data()).prefix(limit), as: UTF8.self)], nil)
        }
    }.resume()
}
