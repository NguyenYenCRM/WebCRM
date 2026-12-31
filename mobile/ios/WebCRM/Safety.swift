import CryptoKit
import Foundation

private let categories = ["danger", "adult", "gambling"]
private let hashSize = 6
private let maxBytes = 20_000_000

/// Đọc file do scripts/build-blocklist.mjs tạo ra; cách xếp dữ liệu ghi ở đầu file đó.
final class Blocklist {
    let version: String
    private let bytes: [UInt8]
    private var sections: [String: Range<Int>] = [:]
    private let words: [String: [String]]
    private let except: [String]

    init?(_ data: Data) {
        bytes = [UInt8](data)
        guard bytes.count > 8, Array(bytes[0..<4]) == Array("WCB1".utf8) else { return nil }
        let size = bytes[4..<8].reduce(0) { $0 << 8 | Int($1) }
        guard size > 0, size <= bytes.count - 8,
              let about = try? JSONSerialization.jsonObject(with: Data(bytes[8..<(8 + size)])) as? [String: Any],
              let version = about["version"] as? String, let counts = about["counts"] as? [String: Int],
              let words = about["words"] as? [String: [String]], let except = about["except"] as? [String] else { return nil }
        self.version = version
        self.words = words
        self.except = except
        var at = 8 + size
        for category in categories {
            guard let count = counts[category], count > 0, count <= (bytes.count - at) / hashSize else { return nil }
            sections[category] = at..<(at + count * hashSize)
            at += count * hashSize
        }
        guard at == bytes.count else { return nil }
    }

    /// `site` là tên miền viết thường. Trang con của một tên bị chặn cũng bị chặn.
    func find(_ site: String, in wanted: [String]) -> String? {
        let labels = site.split(separator: ".")
        let hashes = labels.indices.map { Array(SHA256.hash(data: Data(labels[$0...].joined(separator: ".").utf8)).prefix(hashSize)) }
        let named = !except.contains { site.contains($0) }
        return wanted.first { category in
            hashes.contains { has(sections[category]!, $0) } || named && (words[category] ?? []).contains { site.contains($0) }
        }
    }

    private func has(_ section: Range<Int>, _ hash: [UInt8]) -> Bool {
        var low = 0
        var high = section.count / hashSize - 1
        while low <= high {
            let middle = (low + high) / 2
            let at = section.lowerBound + middle * hashSize
            guard let i = (0..<hashSize).first(where: { bytes[at + $0] != hash[$0] }) else { return true }
            if bytes[at + i] < hash[i] { low = middle + 1 } else { high = middle - 1 }
        }
        return false
    }
}

/// Trả lời một câu hỏi: trang này có bị chặn không. Việc tra nằm hoàn toàn trên máy. Chỉ dùng ở luồng chính.
final class Safety {
    private var list: Blocklist?
    private var switchedOn = categories
    private var allowed: [String] = []
    /// Trang nguy hiểm mà người dùng vẫn chọn mở, chỉ nhớ tới khi tắt ứng dụng.
    private var accepted = Set<String>()
    private var checked = false
    private let saved = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("WebCRM/blocklist.bin")
    private let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForResource = 180
        return URLSession(configuration: configuration)
    }()

    init() {
        let files = [Bundle.main.url(forResource: "blocklist.bin", withExtension: nil, subdirectory: "dist"), saved]
        list = files.compactMap { $0.flatMap { try? Data(contentsOf: $0) }.flatMap(Blocklist.init) }.max { $0.version < $1.version }
    }

    func configure(_ args: [String: Any]) {
        switchedOn = categories.filter { args[$0] as? Bool ?? true }
        allowed = args["allowed"] as? [String] ?? []
    }

    private func site(of url: URL) -> String? {
        guard ["http", "https"].contains(url.scheme?.lowercased() ?? ""), var host = url.host?.lowercased() else { return nil }
        if host.hasSuffix(".") { host.removeLast() }
        if host.hasPrefix("www.") { host.removeFirst(4) }
        return host.isEmpty ? nil : host
    }

    func check(_ url: URL) -> String? {
        guard let site = site(of: url), let category = list?.find(site, in: switchedOn) else { return nil }
        if category == "danger", accepted.contains(site) { return nil }
        return allowed.contains { site == $0 || site.hasSuffix(".\($0)") } ? nil : category
    }

    func accept(_ url: URL) {
        if let site = site(of: url) { accepted.insert(site) }
    }

    /// Danh sách đã quá ba ngày thì hỏi bản mới, mỗi lần mở ứng dụng một lần. Lỗi thì vẫn dùng danh sách đang có.
    func update(from source: String) {
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.timeZone = TimeZone(identifier: "UTC")
        format.dateFormat = "yyyy-MM-dd'T'HH:mm"
        let current = list?.version ?? ""
        guard !checked, current <= format.string(from: Date(timeIntervalSinceNow: -3 * 86_400)) else { return }
        checked = true
        download("\(source)/blocklist-version.txt") { [weak self] text in
            guard String(decoding: text, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines) > current else { return }
            self?.download("\(source)/blocklist.bin") { file in
                guard let self, file.count <= maxBytes, let fresh = Blocklist(file), fresh.version > current else { return }
                self.list = fresh
                try? file.write(to: self.saved, options: .atomic)
            }
        }
    }

    private func download(_ address: String, done: @escaping (Data) -> Void) {
        guard let url = URL(string: address), url.scheme == "https" else { return }
        session.dataTask(with: url) { data, response, _ in
            guard let data, (response as? HTTPURLResponse)?.statusCode == 200 else { return }
            DispatchQueue.main.async { done(data) }
        }.resume()
    }
}
