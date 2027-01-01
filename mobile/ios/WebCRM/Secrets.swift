import Foundation
import LocalAuthentication
import Security

/// Phiên đăng nhập, khóa AI và mật khẩu, cất trong Keychain của máy và không theo bản sao lưu sang máy khác.
enum Secrets {
    private static let names = ["sync", "ai", "passwords"]

    private static func query(_ name: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "webcrm", kSecAttrAccount as String: name]
    }

    /// Chưa lưu gì thì là nil; có mà không đọc được thì báo lỗi, để giao diện không ghi đè lên.
    static func read(_ name: String) throws -> String? {
        guard names.contains(name) else { throw problem(errSecParam) }
        var wanted = query(name)
        wanted[kSecReturnData as String] = true
        var found: CFTypeRef?
        let status = SecItemCopyMatching(wanted as CFDictionary, &found)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = found as? Data, let text = String(data: data, encoding: .utf8) else { throw problem(status) }
        return text
    }

    static func write(_ name: String, _ text: String?) throws {
        guard names.contains(name) else { throw problem(errSecParam) }
        guard let text else {
            let status = SecItemDelete(query(name) as CFDictionary)
            guard status == errSecSuccess || status == errSecItemNotFound else { throw problem(status) }
            return
        }
        let values: [String: Any] = [kSecValueData as String: Data(text.utf8), kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        var status = SecItemUpdate(query(name) as CFDictionary, values as CFDictionary)
        if status == errSecItemNotFound { status = SecItemAdd(query(name).merging(values) { $1 } as CFDictionary, nil) }
        guard status == errSecSuccess else { throw problem(status) }
    }

    /// Keychain còn lại sau khi gỡ ứng dụng; người cài lại từ đầu không nên thấy tài khoản cũ.
    static func removeAll() { names.forEach { SecItemDelete(query($0) as CFDictionary) } }

    private static func problem(_ status: OSStatus) -> NSError {
        NSError(domain: NSOSStatusErrorDomain, code: Int(status), userInfo: [NSLocalizedDescriptionKey: SecCopyErrorMessageString(status, nil) as String? ?? "Lỗi Keychain \(status)"])
    }

    /// Hỏi khuôn mặt, vân tay hoặc mã khóa của máy. Máy không đặt khóa thì không có gì để hỏi.
    static func unlock(_ reason: String, done: @escaping (Bool) -> Void) {
        let context = LAContext()
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else { return done(true) }
        context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { passed, _ in
            DispatchQueue.main.async { done(passed) }
        }
    }
}
