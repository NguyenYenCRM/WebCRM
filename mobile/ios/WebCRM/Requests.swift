import Foundation

/// Lời gọi tới máy chủ đồng bộ, dịch vụ AI và kho ngôn ngữ: chỉ https, không có cookie, dừng được giữa chừng.
final class Requests: NSObject {
    private final class Work {
        let id: String
        let lines: ((String) -> Void)?
        let done: ([String: Any]?, String?) -> Void
        var data = Data()
        var file: (target: URL, limit: Int64, progress: (Int64, Int64) -> Void)?
        var told = Date.distantPast
        var problem: String?

        init(id: String, lines: ((String) -> Void)?, done: @escaping ([String: Any]?, String?) -> Void) {
            self.id = id
            self.lines = lines
            self.done = done
        }
    }

    static let models: URL = {
        var folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("WebCRM/models", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? folder.setResourceValues(values)
        return folder
    }()
    private static let maxBytes = 30_000_000

    private var running: [Int: (work: Work, task: URLSessionTask)] = [:]
    private lazy var session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpShouldSetCookies = false
        configuration.httpCookieAcceptPolicy = .never
        configuration.urlCache = nil
        return URLSession(configuration: configuration, delegate: self, delegateQueue: .main)
    }()

    private func start(_ task: URLSessionTask, _ work: Work) {
        running[task.taskIdentifier] = (work, task)
        task.resume()
    }

    func cancel(_ id: String) { running.values.filter { $0.work.id == id }.forEach { $0.task.cancel() } }

    /// Có `lines`: gửi từng dòng ngay khi tới; câu trả lời báo lỗi thì luôn trả về một lần.
    func send(_ args: [String: Any], lines: @escaping (String) -> Void, done: @escaping ([String: Any]?, String?) -> Void) {
        guard let url = URL(string: args["url"] as? String ?? ""), url.scheme == "https" else { return done(nil, "Chỉ nhận địa chỉ https") }
        let stream = args["stream"] as? Bool ?? false
        var request = URLRequest(url: url)
        request.httpMethod = args["method"] as? String ?? "GET"
        // Trợ lý AI có thể nghĩ lâu trước khi gửi chữ đầu tiên.
        request.timeoutInterval = stream ? 120 : 30
        for (name, value) in args["headers"] as? [String: String] ?? [:] { request.setValue(value, forHTTPHeaderField: name) }
        if let body = args["body"] as? String { request.httpBody = Data(body.utf8) }
        start(session.dataTask(with: request), Work(id: args["id"] as? String ?? "", lines: stream ? lines : nil, done: done))
    }

    /// Chỉ đổi sang tên thật khi đã tải đủ, nên file dở dang không bao giờ bị dùng.
    func fetch(_ id: String, _ address: String, name: String, limit: Int64, progress: @escaping (Int64, Int64) -> Void, done: @escaping (String?) -> Void) {
        guard let url = URL(string: address), url.scheme == "https", let target = Self.model(name) else { return done("Địa chỉ hoặc tên file không hợp lệ") }
        let work = Work(id: id, lines: nil) { _, problem in done(problem) }
        work.file = (target, limit, progress)
        start(session.downloadTask(with: url), work)
    }

    static func model(_ name: String) -> URL? {
        name.range(of: #"^[A-Za-z0-9][\w.-]{0,150}$"#, options: .regularExpression) == nil ? nil : models.appendingPathComponent(name)
    }
    static func list() -> [String: Int] {
        let files = (try? FileManager.default.contentsOfDirectory(at: models, includingPropertiesForKeys: [.fileSizeKey])) ?? []
        return Dictionary(uniqueKeysWithValues: files.map { ($0.lastPathComponent, (try? $0.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) })
    }
}

extension Requests: URLSessionDataDelegate, URLSessionDownloadDelegate {
    private func isGood(_ task: URLSessionTask) -> Bool { (200..<300).contains((task.response as? HTTPURLResponse)?.statusCode ?? 0) }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard let work = running[dataTask.taskIdentifier]?.work else { return }
        work.data.append(data)
        if work.data.count > Self.maxBytes {
            work.problem = "Câu trả lời quá lớn"
            return dataTask.cancel()
        }
        // Cắt ở dấu xuống dòng nên không bao giờ cắt đôi một chữ có dấu.
        guard let lines = work.lines, isGood(dataTask), let end = work.data.lastIndex(of: 10) else { return }
        lines(String(decoding: work.data[work.data.startIndex...end], as: UTF8.self))
        work.data = Data(work.data[work.data.index(after: end)...])
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let work = running.removeValue(forKey: task.taskIdentifier)?.work else { return }
        if let problem = work.problem ?? error?.localizedDescription { return work.done(nil, problem) }
        guard let status = (task.response as? HTTPURLResponse)?.statusCode else { return work.done(nil, "Không có trả lời") }
        var text = String(decoding: work.data, as: UTF8.self)
        if let lines = work.lines, isGood(task) {
            if !text.isEmpty { lines(text + "\n") }
            text = ""
        }
        work.done(["status": status, "text": text], nil)
    }

    /// Khóa và mật khẩu nằm trong lời gọi, nên không đi theo máy chủ sang địa chỉ khác.
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData written: Int64, totalBytesWritten received: Int64, totalBytesExpectedToWrite total: Int64) {
        guard let work = running[downloadTask.taskIdentifier]?.work, let file = work.file else { return }
        if received > file.limit {
            work.problem = "File lớn hơn dự kiến"
            return downloadTask.cancel()
        }
        guard Date().timeIntervalSince(work.told) > 0.2 || received == total else { return }
        work.told = Date()
        file.progress(received, total)
    }

    /// File tạm mất ngay khi hàm này xong, nên phải chuyển đi tại đây.
    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        guard let work = running[downloadTask.taskIdentifier]?.work, let file = work.file else { return }
        guard isGood(downloadTask) else {
            work.problem = "Máy chủ trả lời \((downloadTask.response as? HTTPURLResponse)?.statusCode ?? 0)"
            return
        }
        do {
            try? FileManager.default.removeItem(at: file.target)
            try FileManager.default.moveItem(at: location, to: file.target)
        } catch {
            work.problem = error.localizedDescription
        }
    }
}
