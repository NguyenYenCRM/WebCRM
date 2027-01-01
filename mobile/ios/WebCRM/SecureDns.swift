import Foundation
import Network
import WebKit

/// Các địa chỉ số của một tên miền, theo DNS của mạng.
func lookup(_ host: String, done: @escaping ([String]) -> Void) {
    DispatchQueue.global(qos: .userInitiated).async {
        var hints = addrinfo()
        hints.ai_socktype = SOCK_STREAM
        var first: UnsafeMutablePointer<addrinfo>?
        var found: [String] = []
        if getaddrinfo(host, nil, &hints, &first) == 0 {
            var next = first
            while let item = next {
                var text = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                if getnameinfo(item.pointee.ai_addr, item.pointee.ai_addrlen, &text, socklen_t(text.count), nil, 0, NI_NUMERICHOST) == 0 { found.append(String(cString: text)) }
                next = item.pointee.ai_next
            }
            freeaddrinfo(first)
        }
        DispatchQueue.main.async { done(found) }
    }
}

/// WebKit không cho chọn máy chủ DNS, nhưng từ iOS 17 cho chọn proxy. Khi bật, các trang đi qua một proxy SOCKS5 nhỏ ngay trong ứng dụng;
/// nó hỏi tên miền bằng DNS qua HTTPS rồi nối thẳng tới website. Nội dung https vẫn được mã hóa từ trang tới website.
final class SecureDns {
    private let queue = DispatchQueue(label: "webcrm.dns")
    private var listener: NWListener?
    private var port: NWEndpoint.Port?
    /// Chỉ dùng trên `queue`.
    private var known: [String: (addresses: [String], until: Date)] = [:]
    private let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 4
        return URLSession(configuration: configuration)
    }()

    /// Trả lời false khi máy này không làm được.
    func set(_ on: Bool, stores: [WKWebsiteDataStore], done: @escaping (Bool) -> Void) {
        guard #available(iOS 17.0, *) else { return done(!on) }
        listener?.cancel()
        listener = nil
        port = nil
        guard on else {
            stores.forEach { $0.proxyConfigurations = [] }
            return done(true)
        }
        let parameters = NWParameters.tcp
        parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
        guard let made = try? NWListener(using: parameters) else { return done(false) }
        listener = made
        var answer: ((Bool) -> Void)? = done
        made.stateUpdateHandler = { [weak self, weak made] state in
            DispatchQueue.main.async {
                guard let self, let made, self.listener === made else { return answer = nil }
                switch state {
                case .ready:
                    self.port = made.port
                    stores.forEach(self.apply)
                    answer?(true)
                    answer = nil
                case .failed, .cancelled:
                    answer?(false)
                    answer = nil
                default: break
                }
            }
        }
        made.newConnectionHandler = { [weak self] client in self?.serve(client) }
        made.start(queue: queue)
    }

    /// Cho kho dữ liệu vừa tạo, như kho của tab riêng tư.
    func apply(to store: WKWebsiteDataStore) {
        guard #available(iOS 17.0, *), let port else { return }
        store.proxyConfigurations = [ProxyConfiguration(socksv5Proxy: .hostPort(host: "127.0.0.1", port: port))]
    }

    // MARK: SOCKS5

    private func read(_ from: NWConnection, _ count: Int, then: @escaping ([UInt8]) -> Void) {
        guard count > 0 else { return then([]) }
        from.receive(minimumIncompleteLength: count, maximumLength: count) { data, _, _, error in
            guard error == nil, let data, data.count == count else { return from.cancel() }
            then([UInt8](data))
        }
    }

    private func serve(_ client: NWConnection) {
        client.start(queue: queue)
        read(client, 2) { hello in
            guard hello[0] == 5 else { return client.cancel() }
            self.read(client, Int(hello[1])) { _ in
                client.send(content: Data([5, 0]), completion: .contentProcessed { _ in })
                self.read(client, 4) { request in
                    guard request[0] == 5, request[1] == 1 else { return self.refuse(client, 7) }
                    switch request[3] {
                    case 1: self.read(client, 6) { bytes in
                        self.open(client, ["\(bytes[0]).\(bytes[1]).\(bytes[2]).\(bytes[3])"], bytes)
                    }
                    case 4: self.read(client, 18) { bytes in
                        guard let address = IPv6Address(Data(bytes[0..<16])) else { return client.cancel() }
                        self.connect(client, [.ipv6(address)], self.portOf(bytes))
                    }
                    case 3: self.read(client, 1) { size in
                        self.read(client, Int(size[0]) + 2) { bytes in
                            self.resolve(String(decoding: bytes.dropLast(2), as: UTF8.self)) { self.open(client, $0, bytes) }
                        }
                    }
                    default: self.refuse(client, 8)
                    }
                }
            }
        }
    }

    private func portOf(_ bytes: [UInt8]) -> NWEndpoint.Port {
        NWEndpoint.Port(rawValue: UInt16(bytes[bytes.count - 2]) << 8 | UInt16(bytes[bytes.count - 1])) ?? .any
    }
    private func open(_ client: NWConnection, _ addresses: [String], _ bytes: [UInt8]) {
        connect(client, addresses.prefix(4).map { NWEndpoint.Host($0) }, portOf(bytes))
    }
    private func refuse(_ client: NWConnection, _ code: UInt8) {
        client.send(content: Data([5, code, 0, 1, 0, 0, 0, 0, 0, 0]), completion: .contentProcessed { _ in client.cancel() })
    }

    /// Thử lần lượt từng địa chỉ.
    private func connect(_ client: NWConnection, _ hosts: [NWEndpoint.Host], _ port: NWEndpoint.Port) {
        guard let host = hosts.first else { return refuse(client, 5) }
        let options = NWProtocolTCP.Options()
        options.connectionTimeout = 10
        options.noDelay = true
        let site = NWConnection(host: host, port: port, using: NWParameters(tls: nil, tcp: options))
        var settled = false
        site.stateUpdateHandler = { state in
            switch state {
            case .ready where !settled:
                settled = true
                client.send(content: Data([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]), completion: .contentProcessed { _ in })
                self.pipe(client, site)
                self.pipe(site, client)
            case .waiting where !settled, .failed where !settled:
                settled = true
                site.cancel()
                self.connect(client, Array(hosts.dropFirst()), port)
            case .failed: client.cancel()
            default: break
            }
        }
        site.start(queue: queue)
    }

    /// Một phía gửi xong thì báo cho phía kia chiều đó đã hết; lỗi thì đóng cả hai.
    private func pipe(_ from: NWConnection, _ to: NWConnection) {
        from.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { data, _, complete, error in
            func stop() { from.cancel(); to.cancel() }
            if error != nil { return stop() }
            to.send(content: data, contentContext: complete ? .finalMessage : .defaultMessage, isComplete: complete, completion: .contentProcessed { problem in
                if problem != nil { return stop() }
                if !complete { self.pipe(from, to) }
            })
        }
    }

    // MARK: Hỏi tên

    private func resolve(_ name: String, done: @escaping ([String]) -> Void) {
        let host = name.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "."))
        // Tên trong mạng nội bộ không được gửi ra ngoài để hỏi: để hệ điều hành tự tìm.
        if host.range(of: #"^[^.]+$|\.(local|localhost|internal|intranet|lan|home|corp|arpa)$"#, options: .regularExpression) != nil { return done([host]) }
        if let saved = known[host], saved.until > Date() { return done(saved.addresses) }
        ask("https://1.1.1.1/dns-query", host) { first in
            if let first { return done(self.keep(host, first)) }
            self.ask("https://8.8.8.8/resolve", host) { second in done(second.map { self.keep(host, $0) } ?? [host]) }
        }
    }

    private func keep(_ host: String, _ answer: (addresses: [String], seconds: Double)) -> [String] {
        guard !answer.addresses.isEmpty else { return [host] }
        if known.count > 1000 { known.removeAll() }
        known[host] = (answer.addresses, Date().addingTimeInterval(min(max(answer.seconds, 60), 3600)))
        return answer.addresses
    }

    private func ask(_ server: String, _ host: String, done: @escaping ((addresses: [String], seconds: Double)?) -> Void) {
        var address = URLComponents(string: server)!
        address.queryItems = [URLQueryItem(name: "name", value: host), URLQueryItem(name: "type", value: "A")]
        var request = URLRequest(url: address.url!)
        request.setValue("application/dns-json", forHTTPHeaderField: "Accept")
        session.dataTask(with: request) { data, response, _ in
            self.queue.async {
                guard (response as? HTTPURLResponse)?.statusCode == 200, let data, let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return done(nil) }
                let answers = (body["Answer"] as? [[String: Any]] ?? []).filter { $0["type"] as? Int == 1 }
                let addresses = answers.compactMap { $0["data"] as? String }.filter { $0.range(of: #"^(0|10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\."#, options: .regularExpression) == nil }
                done((addresses, answers.compactMap { ($0["TTL"] as? NSNumber)?.doubleValue }.min() ?? 0))
            }
        }.resume()
    }
}
