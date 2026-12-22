import SwiftUI
import UIKit
import ARKit
import Vision
import AVFoundation

/// EXPERIMENT: finger thickness from a side view of each finger (rear camera, LiDAR for the distance). Seen from above
/// with the hand on its little-finger edge, a straight finger shows its thickness as its outline, the way the flat
/// palm-up scan shows its width. A simulation (2026-12-22) gave 3 mm of scatter from views tilted 25° and under 0.5 mm
/// from a real side view, and tilted frames of the old scans gave no usable thickness at all.
/// This screen only names the poses and records frames (JPEG, LiDAR depth, camera, hand points where Vision finds them)
/// to Documents/SideScans/<date>/ for checking on a computer. Every pose is taken in two sets, to see whether the
/// values repeat. Nothing is measured on the phone yet.
struct SidePose {
    let key: String        // for manifest.json
    let title: String
    let hint: String
    let spoken: String
}

final class FingerSideModel: NSObject, ObservableObject, ARSessionDelegate {
    static let poses = [
        SidePose(key: "flat", title: "หงายมือแบน",
                 hint: "หงายมือขวาบนโต๊ะ นิ้วเหยียดตรง ห่างกันนิดเดียว ให้ทั้งมืออยู่ในกรอบ", spoken: "หงายมือแบนบนโต๊ะ"),
        SidePose(key: "index", title: "นิ้วชี้",
                 hint: "ตั้งมือบนสันมือ นิ้วก้อยติดโต๊ะ เหยียดนิ้วชี้นิ้วเดียว นิ้วอื่นงอเก็บ นิ้วโป้งหลบไปทางฝ่ามือ", spoken: "ตั้งมือบนสันมือ เหยียดนิ้วชี้"),
        SidePose(key: "middle", title: "นิ้วกลาง",
                 hint: "มือตั้งบนสันมือเหมือนเดิม เหยียดนิ้วกลางนิ้วเดียว นิ้วอื่นงอเก็บ", spoken: "เหยียดนิ้วกลาง"),
        SidePose(key: "ring", title: "นิ้วนาง",
                 hint: "มือตั้งบนสันมือเหมือนเดิม เหยียดนิ้วนาง ถ้าเหยียดนิ้วเดียวไม่ได้ ให้เหยียดคู่กับนิ้วก้อย", spoken: "เหยียดนิ้วนาง"),
        SidePose(key: "little", title: "นิ้วก้อย",
                 hint: "มือตั้งบนสันมือเหมือนเดิม เหยียดนิ้วก้อยนิ้วเดียว นิ้วอื่นงอเก็บ", spoken: "เหยียดนิ้วก้อย"),
        SidePose(key: "thumb", title: "นิ้วโป้ง",
                 hint: "กำมือ ตั้งบนสันมือ เหยียดนิ้วโป้งไปข้างหน้าให้ขนานโต๊ะ ไม่ชี้ขึ้นหากล้อง", spoken: "กำมือ เหยียดนิ้วโป้งไปข้างหน้า"),
    ]
    static let sets = 2
    static let perPose = 6                          // frames of one pose
    static let steps = poses.count * sets
    static let accepted = 0.20...0.50               // distance to what is in the middle of the picture (metres)
    static let ideal = 0.25...0.38

    let session = ARSession()
    var viewportSize: CGSize = .zero

    @Published var step = 0                         // which pose, counted through both sets
    @Published var shots = 0                        // frames saved of this pose
    @Published var capturing = false
    @Published var status = ""
    @Published var distance: Double?
    @Published var torchOn = false
    @Published var saving = false
    @Published var finishedURL: URL?

    private var writer: ScanWriter?
    private var takes: [Int: Int] = [:]             // step → how many times it was taken again
    private var total = 0
    private var busy = false
    private var lastTime: TimeInterval = 0
    private var captureFrom = Date.distantPast
    private let visionQueue = DispatchQueue(label: "side.vision", qos: .userInitiated)
    private let speech = AVSpeechSynthesizer()
    private let tick = UIImpactFeedbackGenerator(style: .light)

    var pose: SidePose { FingerSideModel.poses[min(step, FingerSideModel.steps - 1) % FingerSideModel.poses.count] }
    var setNumber: Int { min(step, FingerSideModel.steps - 1) / FingerSideModel.poses.count + 1 }
    var poseNumber: Int { min(step, FingerSideModel.steps - 1) % FingerSideModel.poses.count + 1 }
    var done: Bool { step >= FingerSideModel.steps }

    override init() {
        super.init()
        session.delegate = self
    }

    // MARK: screen on and off

    func open() {
        guard ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth) else { status = "เครื่องนี้ไม่มี LiDAR"; return }
        let config = ARWorldTrackingConfiguration()
        config.frameSemantics = [.sceneDepth]
        config.planeDetection = [.horizontal]
        session.run(config, options: [.resetTracking, .removeExistingAnchors])
        UIApplication.shared.isIdleTimerDisabled = true
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .voicePrompt, options: [.duckOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
        if !done && !saving { announce() }
    }

    /// Leaving the screen: what was recorded is kept, an empty folder is not.
    func close() {
        capturing = false
        setTorch(false)
        session.pause()
        speech.stopSpeaking(at: .immediate)
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        UIApplication.shared.isIdleTimerDisabled = false
        finish()
    }

    func setTorch(_ on: Bool) {
        guard let device = AVCaptureDevice.default(for: .video), device.hasTorch, (try? device.lockForConfiguration()) != nil else { return }
        device.torchMode = on ? .on : .off
        device.unlockForConfiguration()
        torchOn = on
    }

    // MARK: poses

    private func announce() {
        status = pose.hint
        speech.stopSpeaking(at: .immediate)
        let u = AVSpeechUtterance(string: pose.spoken)
        u.voice = AVSpeechSynthesisVoice(language: "th-TH")
        u.rate = 0.52
        speech.speak(u)
    }

    func shoot() {
        guard !capturing, !done, !saving else { return }
        if writer == nil {
            do { writer = try ScanWriter(root: ScanStore.sideRoot) } catch { status = "บันทึกไฟล์ไม่ได้: \(error.localizedDescription)"; return }
        }
        shots = 0
        status = "ถือนิ่ง ๆ"
        tick.prepare()
        captureFrom = Date().addingTimeInterval(0.5)            // the press itself shakes the phone
        capturing = true
    }

    /// Take the pose before this one again. Its earlier frames stay in the file under a lower "take".
    func back() {
        guard !capturing, !saving, step > 0, !done else { return }
        step -= 1
        shots = 0
        takes[step, default: 0] += 1
        announce()
    }

    private func poseDone() {
        capturing = false
        step += 1
        shots = 0
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        if done {
            status = "ครบทุกท่าแล้ว กำลังบันทึก…"
            finish()
        } else {
            announce()
        }
    }

    func finish() {
        guard let w = writer else { return }
        writer = nil
        guard total > 0 else { w.discard(); return }
        saving = true
        let info: [String: Any] = ["kind": "side", "poses": FingerSideModel.poses.map { $0.key }, "sets": FingerSideModel.sets]
        w.finish(palmUp: true, skipped: [:], extra: info) { [weak self] url in
            withExtendedLifetime(w) {}                          // the writer works only while someone holds it
            guard let self = self else { return }
            self.saving = false
            self.finishedURL = url
            self.status = url == nil ? "บันทึกไม่สำเร็จ" : "บันทึกแล้ว"
        }
    }

    // MARK: per frame

    func session(_ session: ARSession, didUpdate frame: ARFrame) {
        let t = frame.timestamp
        guard !busy, t - lastTime >= 0.1 else { return }
        lastTime = t
        let d = FingerSideModel.centreDistance(frame)
        distance = d
        guard capturing, Date() >= captureFrom, viewportSize.width > 0 else { return }
        guard let dist = d, FingerSideModel.accepted.contains(dist) else {
            status = d == nil ? "อ่านระยะไม่ได้ ขยับมือถือเล็กน้อย" : "ระยะไม่พอดี ถือเหนือมือราว 30 ซม."
            return
        }
        guard let w = writer, w.inFlight < 2 else { return }
        status = "ถือนิ่ง ๆ"
        busy = true
        let image = frame.capturedImage
        let W = CGFloat(CVPixelBufferGetWidth(image)), H = CGFloat(CVPixelBufferGetHeight(image))
        // the frame drawn on screen, in image pixels: where the finger is to be looked for
        let vs = viewportSize, toImage = frame.displayTransform(for: .portrait, viewportSize: vs).inverted()
        let r = FingerSideModel.box(in: vs, flat: pose.key == "flat")
        let corners = [CGPoint(x: r.minX, y: r.minY), CGPoint(x: r.maxX, y: r.minY), CGPoint(x: r.maxX, y: r.maxY), CGPoint(x: r.minX, y: r.maxY)]
        let box: [[Double]] = corners.map {
            let p = CGPoint(x: $0.x / vs.width, y: $0.y / vs.height).applying(toImage)
            return [Double(p.x * W), Double(p.y * H)]
        }
        let now = step
        var steady = false
        if case .normal = frame.camera.trackingState { steady = true }
        let about: [String: Any] = ["pose": pose.key, "set": setNumber, "take": takes[now] ?? 0, "box": box, "dist": dist, "tracking": steady]
        visionQueue.async { [weak self] in
            let found = FingerSideModel.handPoints(image, W, H)
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.busy = false
                guard self.capturing, self.step == now, let w = self.writer else { return }
                var entry = about
                entry["lmc"] = found
                let sure = found.count == 21 && found.allSatisfy { $0[2] > 0.3 }
                let hand = sure ? found.map { CGPoint(x: $0[0], y: $0[1]) } : []
                guard w.add(frame: frame, hand: hand, round: self.setNumber, extra: entry) else { return }
                self.total += 1
                self.shots += 1
                self.tick.impactOccurred()
                if self.shots >= FingerSideModel.perPose { self.poseDone() }
            }
        }
    }

    /// The 21 hand points as [x, y, confidence] in image pixels, sure or not: a fist seen from the side is hard for
    /// Vision. Empty when it sees no hand.
    static func handPoints(_ buffer: CVPixelBuffer, _ W: CGFloat, _ H: CGFloat) -> [[Double]] {
        let request = VNDetectHumanHandPoseRequest()
        request.maximumHandCount = 1
        let handler = VNImageRequestHandler(cvPixelBuffer: buffer, orientation: .up, options: [:])
        guard (try? handler.perform([request])) != nil, let obs = request.results?.first,
              let pts = try? obs.recognizedPoints(.all) else { return [] }
        return ScanModel.jointOrder.map { name -> [Double] in
            guard let p = pts[name] else { return [0, 0, 0] }
            return [Double(p.location.x * W), Double((1 - p.location.y) * H), Double(p.confidence)]
        }
    }

    /// Median LiDAR distance (metres) in the middle of the picture.
    static func centreDistance(_ frame: ARFrame) -> Double? {
        guard let depth = frame.sceneDepth?.depthMap else { return nil }
        CVPixelBufferLockBaseAddress(depth, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(depth, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddress(depth) else { return nil }
        let w = CVPixelBufferGetWidth(depth), h = CVPixelBufferGetHeight(depth), bpr = CVPixelBufferGetBytesPerRow(depth)
        var v: [Float] = []
        for i in stride(from: max(0, h / 2 - 8), to: min(h, h / 2 + 9), by: 2) {
            let row = base.advanced(by: i * bpr).assumingMemoryBound(to: Float32.self)
            for j in stride(from: max(0, w / 2 - 8), to: min(w, w / 2 + 9), by: 2) where row[j].isFinite && row[j] > 0.05 { v.append(row[j]) }
        }
        guard v.count >= 20 else { return nil }
        return Double(v.sorted()[v.count / 2])
    }

    /// Where the finger (or the flat hand) goes on screen. At 30 cm the screen is about 18 cm across the table.
    static func box(in size: CGSize, flat: Bool) -> CGRect {
        let w = size.width * (flat ? 0.86 : 0.40), h = size.height * (flat ? 0.56 : 0.32)
        return CGRect(x: (size.width - w) / 2, y: size.height * (flat ? 0.24 : 0.30), width: w, height: h)
    }
}

/// The camera screen: the pose to make, a frame for the finger, one button per pose at the bottom left (the phone is
/// in the left hand, as in ScanView).
struct FingerSideCamera: View {
    @StateObject private var model = FingerSideModel()
    @Environment(\.dismiss) private var dismiss
    @State private var share: SharedFile?

    var body: some View {
        ZStack {
            ARCameraView(session: model.session) { size in model.viewportSize = size }
                .ignoresSafeArea()
            if !model.done {
                Canvas { ctx, size in
                    let r = FingerSideModel.box(in: size, flat: model.pose.key == "flat")
                    ctx.stroke(Path(roundedRect: r, cornerRadius: 24), with: .color(model.capturing ? .green : .white),
                               style: StrokeStyle(lineWidth: 4, dash: model.capturing ? [] : [12, 9]))
                }
                .ignoresSafeArea()
                .allowsHitTesting(false)
                .accessibilityHidden(true)
            }
            VStack(spacing: 10) {
                hud
                Spacer()
                controls
            }
            .padding()
        }
        .onAppear { model.open() }
        .onDisappear { model.close() }
        .sheet(item: $share) { f in ShareSheet(items: [f.url]) }
    }

    private var hud: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !model.done {
                Text("\(model.pose.title) · ท่า \(model.poseNumber)/\(FingerSideModel.poses.count) · รอบ \(model.setNumber)/\(FingerSideModel.sets)")
                    .font(.headline)
            }
            Text(model.status)
                .font(.subheadline)
                .fixedSize(horizontal: false, vertical: true)
            if !model.done {
                if let d = model.distance {
                    Text(String(format: "ระยะ %.0f ซม.", d * 100) + (FingerSideModel.ideal.contains(d) ? "" : " · ให้ได้ราว 30 ซม."))
                        .font(.subheadline.monospacedDigit())
                        .foregroundStyle(FingerSideModel.ideal.contains(d) ? .green : .yellow)
                }
                ProgressView(value: Double(min(model.shots, FingerSideModel.perPose)), total: Double(FingerSideModel.perPose))
                    .tint(.green)
            }
        }
        .foregroundStyle(.white)
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.black.opacity(0.55))
        .clipShape(RoundedRectangle(cornerRadius: 14))
    }

    private var controls: some View {
        VStack(alignment: .leading, spacing: 10) {
            side("ปิด", "xmark") { dismiss() }
            if let url = model.finishedURL {
                Button {
                    DispatchQueue.global(qos: .userInitiated).async {
                        let z = ScanStore.zip(url)
                        DispatchQueue.main.async { share = z.map { SharedFile(url: $0) } }
                    }
                } label: {
                    Label("ส่งไฟล์", systemImage: "square.and.arrow.up").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
            } else if !model.done {
                side(model.torchOn ? "ปิดไฟ" : "ไฟฉาย", model.torchOn ? "flashlight.on.fill" : "flashlight.off.fill") { model.setTorch(!model.torchOn) }
                if model.step > 0 {
                    side("ถ่ายท่าก่อนใหม่", "arrow.counterclockwise") { model.back() }
                        .disabled(model.capturing)
                }
                Button {
                    model.shoot()
                } label: {
                    Text("ถ่าย\(model.pose.title)").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .disabled(model.capturing || model.saving)
            }
        }
        .frame(width: 190)
        .frame(maxWidth: .infinity, alignment: .leading)
        .controlSize(.large)
    }

    private func side(_ title: String, _ icon: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(title, systemImage: icon).frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(.bordered)
        .tint(.white)
    }
}

/// Home screen → ทดลอง: what to do, the camera screen, and the recordings kept so far.
struct FingerSideView: View {
    @State private var showCamera = false
    @State private var saved: [URL] = []
    @State private var share: SharedFile?
    private let supported = ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth)

    var body: some View {
        List {
            Section {
                Label("ใช้โต๊ะสีเข้ม แสงสว่าง ถือมือถือด้วยมือซ้ายเหนือมือขวาราว 30 ซม. ให้ขนานโต๊ะ", systemImage: "1.circle")
                Label("ทำตามท่าที่แอปบอก ให้ปลายนิ้วชี้ไปทางขอบบนจอ และนิ้วอยู่ในกรอบ", systemImage: "2.circle")
                Label("กดปุ่มถ่ายแล้วค้างไว้ราว 2 วินาที เครื่องจะสั่นเมื่อเสร็จแต่ละท่า", systemImage: "3.circle")
                Label("มี \(FingerSideModel.poses.count) ท่า ทำ \(FingerSideModel.sets) รอบ เพื่อดูว่าได้ค่าเดิมไหม", systemImage: "4.circle")
            } header: {
                Text("ทดลอง: ความหนานิ้วจากด้านข้าง")
            } footer: {
                Text(supported ? "ยังไม่แสดงผลในแอป ภาพเก็บไว้ในเครื่องนี้ เพื่อส่งไปวิเคราะห์ในคอม" : "เครื่องนี้ไม่มี LiDAR ใช้หน้านี้ไม่ได้")
            }
            .font(.subheadline)
            Section {
                Button { showCamera = true } label: {
                    Label("เริ่ม", systemImage: "camera").font(.headline)
                }
                .disabled(!supported)
            }
            Section("ที่บันทึกไว้") {
                if saved.isEmpty { Text("ยังไม่มี").foregroundStyle(.secondary) }
                ForEach(saved, id: \.self) { url in
                    Button {
                        DispatchQueue.global(qos: .userInitiated).async {
                            let z = ScanStore.zip(url)
                            DispatchQueue.main.async { share = z.map { SharedFile(url: $0) } }
                        }
                    } label: {
                        Label(url.lastPathComponent.replacingOccurrences(of: "_", with: " "), systemImage: "square.and.arrow.up")
                            .font(.body.monospacedDigit())
                    }
                }
                .onDelete { idx in
                    for i in idx { try? FileManager.default.removeItem(at: saved[i]) }
                    reload()
                }
            }
        }
        .navigationTitle("ความหนานิ้ว")
        .onAppear(perform: reload)
        .fullScreenCover(isPresented: $showCamera, onDismiss: {
            reload()
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { reload() }   // the last frames may still be saving
        }) {
            FingerSideCamera()
        }
        .sheet(item: $share) { f in ShareSheet(items: [f.url]) }
    }

    private func reload() { saved = ScanStore.list(in: ScanStore.sideRoot) }
}
