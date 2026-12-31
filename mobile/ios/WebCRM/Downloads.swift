import QuickLook
import UIKit
import WebKit

/// File tải về nằm trong thư mục Documents, hiện trong ứng dụng Tệp ở mục "Trên iPhone" hoặc "Trên iPad" > WebCRM.
final class Downloads: NSObject {
    private final class Item {
        let id = UUID().uuidString
        let download: WKDownload
        var name = "File"
        var partial: URL?
        var watcher: NSKeyValueObservation?
        init(_ download: WKDownload) { self.download = download }
    }

    private unowned let controller: BrowserController
    private var running: [Item] = []
    private var previewed: URL?
    private let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    /// Mã file đã tải xong và tên file của nó, để còn mở được sau khi ứng dụng khởi động lại.
    private var finished: [String: String] {
        get { UserDefaults.standard.dictionary(forKey: "downloads") as? [String: String] ?? [:] }
        set { UserDefaults.standard.set(newValue, forKey: "downloads") }
    }

    init(controller: BrowserController) { self.controller = controller }

    func watch(_ download: WKDownload) {
        running.append(Item(download))
        download.delegate = self
    }

    func cancel(_ id: String) {
        guard let item = running.first(where: { $0.id == id }) else { return }
        running.removeAll { $0 === item }
        item.download.cancel { _ in }
        if let partial = item.partial { try? FileManager.default.removeItem(at: partial) }
    }

    /// Ứng dụng bị tắt giữa chừng thì việc tải cũng dừng.
    func check(_ ids: [String]) {
        for id in ids where !running.contains(where: { $0.id == id }) {
            let name = finished[id]
            controller.emit("download", ["id": id, "name": name ?? "File", "status": name == nil ? "failed" : "done", "received": 0, "total": 0])
        }
    }

    func open(_ id: String) {
        guard let name = finished[id], case let file = folder.appendingPathComponent(name), FileManager.default.fileExists(atPath: file.path) else {
            return controller.toast("File không còn trên máy.")
        }
        guard QLPreviewController.canPreview(file as NSURL) else { return controller.present(sharing: [file]) }
        previewed = file
        let preview = QLPreviewController()
        preview.dataSource = self
        controller.present(preview, animated: true)
    }

    private func item(_ download: WKDownload) -> Item? { running.first { $0.download === download } }

    private func report(_ item: Item, _ status: String) {
        let progress = item.download.progress
        controller.emit("download", ["id": item.id, "name": item.name, "status": status, "received": max(0, progress.completedUnitCount), "total": max(0, progress.totalUnitCount)])
    }

    private func freeName(_ suggested: String) -> String {
        let clean = (suggested as NSString).lastPathComponent.trimmingCharacters(in: CharacterSet(charactersIn: ". ").union(.controlCharacters))
        let name = clean.isEmpty || clean == "/" ? "file" : String(clean.prefix(150))
        let (stem, ending) = ((name as NSString).deletingPathExtension, (name as NSString).pathExtension)
        var candidate = name
        var count = 1
        while FileManager.default.fileExists(atPath: folder.appendingPathComponent(candidate).path) {
            candidate = "\(stem) (\(count))" + (ending.isEmpty ? "" : ".\(ending)")
            count += 1
        }
        return candidate
    }
}

extension Downloads: WKDownloadDelegate {
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        guard let item = item(download) else { return completionHandler(nil) }
        item.name = freeName(suggestedFilename)
        let partial = FileManager.default.temporaryDirectory.appendingPathComponent(item.id)
        item.partial = partial
        report(item, "running")
        var last = Date.distantPast
        item.watcher = download.progress.observe(\.completedUnitCount) { [weak self, weak item] _, _ in
            DispatchQueue.main.async {
                guard let self, let item, self.running.contains(where: { $0 === item }), Date().timeIntervalSince(last) > 0.5 else { return }
                last = Date()
                self.report(item, "running")
            }
        }
        completionHandler(partial)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let item = item(download), let partial = item.partial else { return }
        running.removeAll { $0 === item }
        do {
            // Trong lúc tải có thể đã có file khác trùng tên.
            item.name = freeName(item.name)
            try FileManager.default.moveItem(at: partial, to: folder.appendingPathComponent(item.name))
            finished[item.id] = item.name
            report(item, "done")
        } catch {
            report(item, "failed")
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        guard let item = item(download) else { return }
        running.removeAll { $0 === item }
        if let partial = item.partial { try? FileManager.default.removeItem(at: partial) }
        report(item, "failed")
    }
}

extension Downloads: QLPreviewControllerDataSource {
    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { previewed == nil ? 0 : 1 }
    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem { previewed! as NSURL }
}
