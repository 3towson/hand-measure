import SwiftUI
import WebKit
import UIKit

/// Serves the bundled pages (engine.html, and hand3d.html with three.js), the files of one scan, whose hand it is (real.json) and that hand's finger thickness
/// from a side recording (thickness.json) under hm://local/.
final class LocalSchemeHandler: NSObject, WKURLSchemeHandler {
    let scanDir: URL
    init(scanDir: URL) { self.scanDir = scanDir }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let path = url.path
        if path == "/real.json" {
            let person = People.name(of: scanDir)
            let about: [String: Any] = ["name": person, "real": People.real(person)]
            reply(task, url, (try? JSONSerialization.data(withJSONObject: about)) ?? Data("{}".utf8), "application/json")
            return
        }
        if path == "/thickness.json" {
            reply(task, url, ScanStore.side(of: People.name(of: scanDir)) ?? Data("null".utf8), "application/json")
            return
        }
        var file: URL?
        if ["/engine.html", "/hand3d.html", "/three.module.min.js", "/OrbitControls.js"].contains(path) {
            let name = url.deletingPathExtension().lastPathComponent
            file = Bundle.main.url(forResource: name, withExtension: url.pathExtension)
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
        case "js": mime = "text/javascript"                        // a module script is refused under any other type
        case "jpg", "jpeg": mime = "image/jpeg"
        default: mime = "application/octet-stream"
        }
        reply(task, url, data, mime)
    }

    private func reply(_ task: WKURLSchemeTask, _ url: URL, _ data: Data, _ mime: String) {
        let headers = ["Content-Type": mime, "Content-Length": "\(data.count)", "Cache-Control": "no-store"]
        if let resp = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) {
            task.didReceive(resp)
        }
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

/// Messages from the engine page: copy text, save the result, keep the real sizes typed into the table.
final class EngineBridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    let scanDir: URL
    weak var web: WKWebView?
    var onStatus: (String) -> Void = { _ in }
    var onSide: (SideResult) -> Void = { _ in }
    var live = false                    // out of sight (FingerSideView): only the message matters, no table is drawn
    init(scanDir: URL) { self.scanDir = scanDir }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        let text = body["text"] as? String ?? ""
        switch type {
        case "copy":
            UIPasteboard.general.string = text
        case "result":
            try? text.write(to: scanDir.appendingPathComponent("result.txt"), atomically: true, encoding: .utf8)
            keepHand(body["hand"] as? String ?? "")
            People.writeCSV()
            onStatus("done")
        case "side":                                    // finger thickness: a side recording, measured
            let data = Data(text.utf8)
            try? data.write(to: scanDir.appendingPathComponent("side.json"), options: .atomic)
            if let side = try? JSONDecoder().decode(SideResult.self, from: data) { onSide(side) }
        case "real":
            let typed = body["values"] as? [String: Any] ?? [:]
            People.setReal(typed.compactMapValues { ($0 as? NSNumber)?.doubleValue }, for: People.name(of: scanDir))
        case "error":
            // no value from this version: the numbers of an older one must not stay as if they still held
            try? "version\t\(AppVersion.now)".write(to: scanDir.appendingPathComponent("result.txt"), atomically: true, encoding: .utf8)
            keepHand("")
            People.writeCSV()
            onStatus("error: " + text)
        default:
            break
        }
    }

    /// hand.json: the values the 3D hand is built from (HandView). Empty: this scan has none, and an older one must not stay.
    private func keepHand(_ values: String) {
        let file = scanDir.appendingPathComponent("hand.json")
        if values.isEmpty {
            try? FileManager.default.removeItem(at: file)
        } else {
            try? values.write(to: file, atomically: true, encoding: .utf8)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { run() }

    /// iOS can end the page (memory): no message will come any more.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { onStatus("error: page ended") }

    /// Measures the scan. For a side recording it can be called again after every pose: only new frames are measured.
    func run() {
        web?.evaluateJavaScript("window.sideLive = \(live); window.runScan && window.runScan('scan/')", completionHandler: nil)
    }
}

struct EngineWebView: UIViewRepresentable {
    let scanDir: URL
    let bridge: EngineBridge
    var page = "engine.html"

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(LocalSchemeHandler(scanDir: scanDir), forURLScheme: "hm")
        config.userContentController.add(bridge, name: "hm")
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = bridge
        bridge.web = web
        web.isOpaque = false
        if let url = URL(string: "hm://local/" + page) { web.load(URLRequest(url: url)) }
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    static func dismantleUIView(_ uiView: WKWebView, coordinator: ()) {
        uiView.configuration.userContentController.removeScriptMessageHandler(forName: "hm")
    }
}

/// Measures the side recordings that need it (ScanStore.unmeasuredSides) one after the other, out of sight. One that cannot
/// be measured is left out until the app starts again, so that it does not hold up the others.
final class SideCatchUp: ObservableObject {
    @Published private(set) var bridge: EngineBridge?      // to the page measuring one now; nil when none is left
    @Published private(set) var left = 0
    private static var failed: Set<String> = []            // recording and the time its frames were saved
    private static let limit = 60                          // seconds for one recording, with the app in use; on a computer the longest took 5
    private var person: String?

    /// person: only that hand's recordings.
    func start(person: String? = nil) {
        self.person = person
        next()
    }

    /// The page is going out of sight and may be put to sleep: that is no fault of the recording.
    func stop() { bridge = nil }

    private static func key(_ item: (dir: URL, saved: Date)) -> String {
        "\(item.dir.lastPathComponent) \(item.saved.timeIntervalSince1970)"
    }

    private func next() {
        let todo = ScanStore.unmeasuredSides(of: person).filter { !SideCatchUp.failed.contains(SideCatchUp.key($0)) }
        left = todo.count
        guard let item = todo.first else { bridge = nil; return }
        if let now = bridge, now.scanDir == item.dir { return }        // being measured
        let b = EngineBridge(scanDir: item.dir)
        b.live = true
        b.onSide = { [weak self] _ in self?.next() }
        b.onStatus = { [weak self, weak b] status in
            if status.hasPrefix("error"), let b = b { self?.giveUp(b, item) }
        }
        bridge = b
        watch(b, item, SideCatchUp.limit)
    }

    private func watch(_ b: EngineBridge, _ item: (dir: URL, saved: Date), _ seconds: Int) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self, weak b] in
            guard let self = self, let b = b, self.bridge === b else { return }
            let left = UIApplication.shared.applicationState == .active ? seconds - 1 : seconds
            if left > 0 { self.watch(b, item, left) } else { self.giveUp(b, item) }
        }
    }

    private func giveUp(_ b: EngineBridge, _ item: (dir: URL, saved: Date)) {
        guard bridge === b else { return }                 // done long ago
        SideCatchUp.failed.insert(SideCatchUp.key(item))
        bridge = nil
        next()
    }
}

/// The page of a SideCatchUp. It must be on screen, or iOS may put it to sleep.
struct SideCatchUpPage: View {
    @ObservedObject var work: SideCatchUp

    var body: some View {
        if let bridge = work.bridge {
            EngineWebView(scanDir: bridge.scanDir, bridge: bridge)
                .id(ObjectIdentifier(bridge))
                .frame(width: 2, height: 2)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
    }
}

struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }
    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}

/// The result of a scan, and the way on from there: length and width, then finger thickness (FingerSideCamera), then the 3D hand.
/// Also the result of a side recording by itself.
struct ResultView: View {
    let scanURL: URL
    @StateObject private var holder = BridgeHolder()
    @StateObject private var thickness = SideCatchUp()
    @State private var ready = false                       // the scan's page is shown
    @State private var shareURL: URL?
    @State private var zipping = false
    @State private var person = ""
    @State private var typed = ""
    @State private var naming = false
    @State private var hasThickness = false                // this person's fingers were measured from the side, by this version
    @State private var takingThickness = false
    @State private var sidesBefore = 0                     // side recordings there were when the camera screen opened
    @State private var showHand = false
    @State private var thenHand = false                    // the thickness was just taken: show the 3D hand once the scan is measured again
    private var isScan: Bool { scanURL.deletingLastPathComponent().lastPathComponent != ScanStore.sideRoot.lastPathComponent }

    final class BridgeHolder: ObservableObject {
        var bridge: EngineBridge?
        @Published var measured = false     // the page has answered, with values or without
        @Published var has3D = false        // the scan is measured and has what the 3D hand needs
        func get(_ dir: URL) -> EngineBridge {
            if let b = bridge, b.scanDir == dir { return b }
            let b = EngineBridge(scanDir: dir)
            b.onStatus = { [weak self] _ in
                self?.has3D = FileManager.default.fileExists(atPath: dir.appendingPathComponent("hand.json").path)
                self?.measured = true
            }
            bridge = b
            return b
        }
    }

    /// Shows the scan, or measures it again when it is shown already. After an update of the app the person's finger
    /// thickness is from another version and does not count: it is measured first, else the scan would be saved with
    /// thickness estimated from the width.
    private func measure() {
        holder.measured = false
        if isScan && !person.isEmpty { thickness.start(person: person) }
        if thickness.bridge != nil {
            ready = false
        } else if ready {
            holder.bridge?.run()
        } else {
            ready = true
        }
    }

    @ViewBuilder private var page: some View {
        if ready {
            VStack(spacing: 0) {
                EngineWebView(scanDir: scanURL, bridge: holder.get(scanURL))
                    .ignoresSafeArea(edges: isScan && holder.measured ? Edge.Set() : Edge.Set.bottom)
                if isScan && holder.measured { next }
            }
            .ignoresSafeArea(.keyboard, edges: .bottom)             // the button stays below the number pad
        } else {
            VStack(spacing: 12) {
                ProgressView()
                if thickness.left > 0 {
                    Text("กำลังวัดความหนานิ้วของ \(person) ใหม่ด้วยเวอร์ชัน \(AppVersion.now) (เหลือ \(thickness.left) ชุด) แล้วจะแสดงผลสแกน")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                SideCatchUpPage(work: thickness)
            }
            .padding()
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    /// The way on: finger thickness first, then the 3D hand.
    private var next: some View {
        VStack(spacing: 8) {
            if !holder.has3D {
                Text("ไม่ได้ความยาวหรือความกว้างมือ กลับไปสแกนใหม่ก่อน")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            } else if hasThickness || person.isEmpty {
                step("ดูมือ 3D", "hand.raised.fill") { showHand = true }
                    .buttonStyle(.borderedProminent)
                if !person.isEmpty {
                    step("วัดความอ้วนนิ้วใหม่", "camera") { takeThickness() }
                        .buttonStyle(.bordered)
                }
            } else {
                step("ต่อไป: วัดความอ้วนนิ้ว", "camera") { takeThickness() }
                    .buttonStyle(.borderedProminent)
                step("ข้ามไปดูมือ 3D (ความอ้วนนิ้วเป็นค่าประมาณ)", "hand.raised") { showHand = true }
                    .buttonStyle(.bordered)
            }
        }
        .controlSize(.large)
        .padding(.horizontal)
        .padding(.vertical, 8)
    }

    private func step(_ title: String, _ icon: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(title, systemImage: icon)
                .font(.headline)
                .frame(maxWidth: .infinity)
        }
    }

    private func takeThickness() {
        sidesBefore = ScanStore.list(in: ScanStore.sideRoot).count
        takingThickness = true
    }

    private func lookForThickness() { hasThickness = ScanStore.side(of: person) != nil }

    var body: some View {
        page
            .navigationTitle(person.isEmpty ? "ผลวัดมือ" : "มือของ \(person)")
            .navigationBarTitleDisplayMode(.inline)
            .onAppear {
                person = People.name(of: scanURL)
                lookForThickness()
                if !ready { measure() }
            }
            .onChange(of: holder.measured) { _, measured in
                guard measured else { return }
                lookForThickness()
                if thenHand && holder.has3D { showHand = true }
                thenHand = false
            }
            .navigationDestination(isPresented: $showHand) {
                HandView(scanURL: scanURL, person: person)
            }
            .fullScreenCover(isPresented: $takingThickness, onDismiss: {
                // also after a recording that was broken off: the fingers it gave count
                if thenHand || ScanStore.list(in: ScanStore.sideRoot).count != sidesBefore { measure() }
            }) {
                FingerSideCamera(scan: scanURL) { thenHand = true }
            }
            .onChange(of: thickness.bridge == nil) { _, none in
                if none { ready = true }
            }
            .alert("มือของใคร", isPresented: $naming) {
                TextField("ชื่อเล่นหรือรหัส", text: $typed)
                Button("บันทึก") {
                    People.setName(typed, of: scanURL)
                    person = People.name(of: scanURL)
                    measure()                   // again: finger thickness and real sizes belong to the person
                }
                Button("ยกเลิก", role: .cancel) {}
            } message: {
                Text("ค่าที่วัดจริงเก็บแยกตามชื่อ ใช้ชื่อเดิมกับมือเดิมทุกครั้ง")
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        typed = person
                        naming = true
                    } label: {
                        Label(person.isEmpty ? "ใส่ชื่อ" : "แก้ชื่อ", systemImage: "person.crop.circle")
                    }
                }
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

/// The 3D hand built from this scan's values, to turn around (hand3d.html, web/hand3d.js). Nothing leaves the phone.
struct HandView: View {
    let scanURL: URL
    let person: String
    @StateObject private var holder = ResultView.BridgeHolder()

    var body: some View {
        EngineWebView(scanDir: scanURL, bridge: holder.get(scanURL), page: "hand3d.html")
            .ignoresSafeArea(edges: .bottom)
            .navigationTitle(person.isEmpty ? "มือ 3D" : "มือ 3D ของ \(person)")
            .navigationBarTitleDisplayMode(.inline)
    }
}

struct SharedFile: Identifiable {
    let url: URL
    var id: String { url.path }
}
