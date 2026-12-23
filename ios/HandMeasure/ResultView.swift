import SwiftUI
import WebKit
import UIKit

/// Serves the bundled engine page and the files of one scan under hm://local/.
final class LocalSchemeHandler: NSObject, WKURLSchemeHandler {
    let scanDir: URL
    init(scanDir: URL) { self.scanDir = scanDir }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let path = url.path
        var file: URL?
        if path == "/engine.html" {
            file = Bundle.main.url(forResource: "engine", withExtension: "html")
        } else if path.hasPrefix("/scan/") {
            let name = String(path.dropFirst("/scan/".count))
            if !name.isEmpty, !name.contains("/"), !name.contains("..") { file = scanDir.appendingPathComponent(name) }
        }
        guard let f = file, let data = try? Data(contentsOf: f) else {
            task.didFailWithError(NSError(domain: "hm", code: 404, userInfo: [NSLocalizedDescriptionKey: "not found: \(path)"]))
            return
        }
        let ext = f.pathExtension.lowercased()
        let mime: String
        switch ext {
        case "html": mime = "text/html; charset=utf-8"
        case "json": mime = "application/json"
        case "jpg", "jpeg": mime = "image/jpeg"
        default: mime = "application/octet-stream"
        }
        let headers = ["Content-Type": mime, "Content-Length": "\(data.count)", "Cache-Control": "no-store"]
        if let resp = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) {
            task.didReceive(resp)
        }
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

/// Messages from the engine page: copy text, save the result.
final class EngineBridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    let scanDir: URL
    var onStatus: (String) -> Void = { _ in }
    init(scanDir: URL) { self.scanDir = scanDir }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        let text = body["text"] as? String ?? ""
        switch type {
        case "copy":
            UIPasteboard.general.string = text
        case "result":
            try? text.write(to: scanDir.appendingPathComponent("result.txt"), atomically: true, encoding: .utf8)
            onStatus("done")
        case "error":
            // no value from this version: the numbers of an older one must not stay as if they still held
            try? "version\t\(AppVersion.now)".write(to: scanDir.appendingPathComponent("result.txt"), atomically: true, encoding: .utf8)
            onStatus("error: " + text)
        default:
            break
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.evaluateJavaScript("window.runScan && window.runScan('scan/')", completionHandler: nil)
    }
}

struct EngineWebView: UIViewRepresentable {
    let scanDir: URL
    let bridge: EngineBridge

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(LocalSchemeHandler(scanDir: scanDir), forURLScheme: "hm")
        config.userContentController.add(bridge, name: "hm")
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = bridge
        web.isOpaque = false
        if let url = URL(string: "hm://local/engine.html") { web.load(URLRequest(url: url)) }
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    static func dismantleUIView(_ uiView: WKWebView, coordinator: ()) {
        uiView.configuration.userContentController.removeScriptMessageHandler(forName: "hm")
    }
}

struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }
    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}

struct ResultView: View {
    let scanURL: URL
    @StateObject private var holder = BridgeHolder()
    @State private var shareURL: URL?
    @State private var zipping = false

    final class BridgeHolder: ObservableObject {
        var bridge: EngineBridge?
        func get(_ dir: URL) -> EngineBridge {
            if let b = bridge, b.scanDir == dir { return b }
            let b = EngineBridge(scanDir: dir)
            bridge = b
            return b
        }
    }

    var body: some View {
        EngineWebView(scanDir: scanURL, bridge: holder.get(scanURL))
            .ignoresSafeArea(edges: .bottom)
            .navigationTitle("ผลวัดมือ")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        zipping = true
                        DispatchQueue.global(qos: .userInitiated).async {
                            let z = ScanStore.zip(scanURL)
                            DispatchQueue.main.async { zipping = false; shareURL = z }
                        }
                    } label: {
                        if zipping { ProgressView() } else { Label("ส่งไฟล์สแกน", systemImage: "square.and.arrow.up") }
                    }
                    .disabled(zipping)
                }
            }
            .sheet(item: Binding(get: { shareURL.map { SharedFile(url: $0) } }, set: { shareURL = $0?.url })) { f in
                ShareSheet(items: [f.url])
            }
    }
}

struct SharedFile: Identifiable {
    let url: URL
    var id: String { url.path }
}
