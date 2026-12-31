// In ra chữ đọc được trong một ảnh chụp màn hình (chỉ macOS), để nhật ký cho biết hộp thoại báo lỗi gì.
import AppKit
import Vision

let image = NSImage(contentsOfFile: CommandLine.arguments[1])!
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
try VNImageRequestHandler(cgImage: image.cgImage(forProposedRect: nil, context: nil, hints: nil)!).perform([request])
for line in request.results ?? [] { print(line.topCandidates(1).first?.string ?? "") }
