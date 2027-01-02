// Hỏi Touch ID hoặc mật khẩu đăng nhập máy Mac. Máy không có Touch ID (kể cả Hackintosh) thì macOS hiện ô nhập mật khẩu.
// Dùng: WebCRM <lý do>. Mã trả về: 0 đúng chủ máy, 1 bị hủy hoặc sai, 2 máy chưa đặt mật khẩu, 3 không hỏi được.
import Foundation
import LocalAuthentication

let context = LAContext()
var problem: NSError?
func code(_ error: Error?) -> Int32 {
    guard let error = error as NSError? else { return 3 }
    fputs("\(error.domain) \(error.code): \(error.localizedDescription)\n", stderr)
    guard error.domain == LAError.errorDomain else { return 3 }
    switch LAError.Code(rawValue: error.code) {
    case .passcodeNotSet: return 2
    case .userCancel, .appCancel, .systemCancel, .authenticationFailed, .userFallback: return 1
    default: return 3
    }
}

guard CommandLine.arguments.count == 2 else { exit(3) }
guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &problem) else { exit(code(problem)) }
context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: CommandLine.arguments[1]) { passed, error in
    exit(passed ? 0 : code(error))
}
RunLoop.main.run()
