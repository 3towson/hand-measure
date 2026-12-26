import SwiftUI
import UIKit
import ARKit
import Vision
import AVFoundation

/// Finger thickness from a side view of each finger (rear camera, LiDAR for the distance), the second step after a scan
/// (ResultView). Seen from above
/// with the hand on its little-finger edge, a straight finger shows its thickness as its outline, the way the flat
/// palm-up scan shows its width. The first recording (2026-12-22) was taken with the back of the hand up in every finger
/// pose, which nobody noticed until it was on a computer. So the engine page (web/side.js) measures each pose right after
/// it is taken, and a pose that shows the nail instead of the side is refused at once.
/// The four fingers are taken in the same pose, one after the other ("left_index" to "left_little", from version 18): the hand on its edge,
/// that finger bent at its knuckle to the left of the screen, the others up. (Before, index and middle were held up alone and ring and little
/// bent together, and people mixed the three poses up.) The thumb shows its nail, level with the table ("print", from
/// version 14; it may lie on it or not). The back of the hand ("back", from version 15) gives no thickness but the places of the
/// joints, for the 3D hand.
/// The flat hand the other poses are compared with comes from the person's scan; it is asked for only when that is no use.
/// Frames (JPEG, LiDAR depth, camera, hand points where Vision finds them) go to Documents/SideScans/<date>/ with
/// person.txt, as for a scan, and side.json, the result. Two sets of every pose, to see whether the values repeat.
struct SidePose {
    let key: String        // for manifest.json; the engine knows the poses by these names
    let title: String
    let picture: String    // Poses/pose-<picture>.png: the owner's drawings, or drawn by tools/make_pose_art.py
    let hint: String
    let spoken: String
    var wide: Bool { key != "print" }              // the whole hand goes into the frame, not one finger
    var left: Bool { key.hasPrefix("left_") }      // one of the four fingers
}

final class FingerSideModel: NSObject, ObservableObject, ARSessionDelegate {
    static let poses = [
        SidePose(key: "flat", title: "หงายมือแบน", picture: "flat",
                 hint: "หงายมือขวาบนโต๊ะ นิ้วเหยียดตรง ห่างกันนิดเดียว ให้ทั้งมืออยู่ในกรอบ", spoken: "หงายมือแบนบนโต๊ะ"),
        SidePose(key: "left_index", title: "นิ้วชี้", picture: "left-index",
                 hint: "ตั้งมือบนสันมือเหมือนจะจับมือทักทาย นิ้วก้อยอยู่ล่าง พับนิ้วชี้จากโคนนิ้วให้ชี้ไปทางซ้าย นิ้วอื่นรวมทั้งนิ้วโป้งชี้ขึ้นขอบบนจอ", spoken: "ตั้งมือบนสันมือ ให้นิ้วชี้ชี้ไปทางซ้าย นิ้วอื่นชี้ขึ้น"),
        SidePose(key: "left_middle", title: "นิ้วกลาง", picture: "left-middle",
                 hint: "ท่าเดิม เปลี่ยนเป็นนิ้วกลางชี้ไปทางซ้าย นิ้วอื่นชี้ขึ้น", spoken: "เปลี่ยนเป็นนิ้วกลางชี้ไปทางซ้าย"),
        SidePose(key: "left_ring", title: "นิ้วนาง", picture: "left-ring",
                 hint: "ท่าเดิม เปลี่ยนเป็นนิ้วนางชี้ไปทางซ้าย นิ้วอื่นชี้ขึ้น", spoken: "เปลี่ยนเป็นนิ้วนางชี้ไปทางซ้าย"),
        SidePose(key: "left_little", title: "นิ้วก้อย", picture: "left-little",
                 hint: "ท่าเดิม เปลี่ยนเป็นนิ้วก้อยชี้ไปทางซ้าย นิ้วอื่นชี้ขึ้น", spoken: "เปลี่ยนเป็นนิ้วก้อยชี้ไปทางซ้าย"),
        SidePose(key: "print", title: "นิ้วโป้ง", picture: "print",
                 hint: "กำมือ ยื่นนิ้วโป้งไปทางขอบบนจอให้พ้นนิ้วอื่น ขนานกับโต๊ะ จะวางแตะโต๊ะหรือยกไว้ก็ได้ ต้องเห็นเล็บเต็ม", spoken: "กำมือ ยื่นนิ้วโป้งไปข้างหน้า ให้เห็นเล็บเต็ม"),
        SidePose(key: "back", title: "หลังมือ", picture: "back",
                 hint: "คว่ำมือขวาวางราบบนโต๊ะ นิ้วเหยียดตรง ห่างกันนิดเดียว ปลายนิ้วชี้ไปทางขอบบนจอ ให้ทั้งมืออยู่ในกรอบ (ใช้หาข้อนิ้วของมือ 3D)", spoken: "คว่ำมือวางราบบนโต๊ะ นิ้วเหยียดตรง"),
    ]
    static let names = [(key: "index", name: "นิ้วชี้"), (key: "middle", name: "นิ้วกลาง"), (key: "ring", name: "นิ้วนาง"), (key: "little", name: "นิ้วก้อย"), (key: "thumb", name: "นิ้วโป้ง")]
    static let sets = 2
    static let perPose = 6                          // frames of one pose
    /// The poses to take, in order. The flat hand and its back are taken once; no flat hand is asked for when the scan's will do.
    struct Step {
        let pose: Int                               // in poses
        let set: Int
    }
    static func plan(flat: Bool) -> [Step] {
        var out: [Step] = []
        for set in 1...sets {
            for i in poses.indices {
                let once = poses[i].key == "flat" || poses[i].key == "back"
                if (once && set > 1) || (poses[i].key == "flat" && !flat) { continue }
                out.append(Step(pose: i, set: set))
            }
        }
        return out
    }
    static let accepted = 0.20...0.50               // distance to what is in the middle of the picture (metres)
    static let ideal = 0.25...0.38
    static let about: [String: Any] = ["kind": "side", "poses": poses.map { $0.key }, "sets": sets]     // for manifest.json
    static let checkTime = 10.0                     // seconds to wait for the engine; without an answer the recording goes on
    static let prepareTime = 25.0                   // the same for the flat hands of the scan, up to 24 pictures

    enum Phase: Equatable {
        case preparing                              // the engine page is looking at the flat hands of the scan
        case ready                                  // waiting for the button
        case capturing                              // saving the frames of this pose
        case checking                               // the engine page is measuring them
        case refused                                // no use; status says why: take it again or skip it
        case saving
        case done
    }

    let session = ARSession()
    var viewportSize: CGSize = .zero

    @Published private(set) var plan = FingerSideModel.plan(flat: true)
    @Published var step = 0                         // which pose of the plan
    @Published var shots = 0                        // frames saved of this pose
    @Published private(set) var phase = Phase.ready
    @Published var status = ""
    @Published var distance: Double?
    @Published var torchOn = false
    @Published private(set) var bridge: EngineBridge?     // to the engine page measuring this recording, from the first pose on
    @Published private(set) var finishedURL: URL?
    @Published private(set) var kept = false        // refused, but an earlier take of this pose is good and stays in use

    private var writer: ScanWriter?
    private let scan: URL?                          // where the flat hand comes from
    private var takes: [String: Int] = [:]          // set and pose → its latest take (0, 1, ...); earlier ones stay in the file, and count when a later one is no use
    private var total = 0
    private(set) var closed = false                 // the screen was left, by the user or at the end
    private var unsaved = false                     // frames taken since manifest.json was last written
    private var busy = false
    private var lastTime: TimeInterval = 0
    private var captureFrom = Date.distantPast
    private let light = SteadyLight()
    private let visionQueue = DispatchQueue(label: "side.vision", qos: .userInitiated)
    private let speech = AVSpeechSynthesizer()
    private let tick = UIImpactFeedbackGenerator(style: .light)

    private var now: Step { plan[min(step, plan.count - 1)] }
    var pose: SidePose { FingerSideModel.poses[now.pose] }
    var setNumber: Int { now.set }
    /// Which pose of its set this is, and of how many.
    var poseNumber: Int { plan.prefix(min(step, plan.count - 1) + 1).filter { $0.set == now.set }.count }
    var posesInSet: Int { plan.filter { $0.set == now.set }.count }
    var capturing: Bool { phase == .capturing }
    private var key: String { "\(setNumber) \(pose.key)" }
    private var take: Int { takes[key] ?? 0 }

    init(scan: URL?) {
        self.scan = scan
        super.init()
        session.delegate = self
    }

    // MARK: screen on and off

    func open() {
        closed = false
        guard ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth) else { status = "เครื่องนี้ไม่มี LiDAR"; return }
        let config = ARWorldTrackingConfiguration()
        config.frameSemantics = [.sceneDepth]
        config.planeDetection = [.horizontal]
        session.run(config, options: [.resetTracking, .removeExistingAnchors])
        UIApplication.shared.isIdleTimerDisabled = true
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .voicePrompt, options: [.duckOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
        guard phase == .ready else { return }
        let hands = scan.map { ScanStore.flatHands(of: $0) } ?? []
        if writer == nil, let scan = scan, !hands.isEmpty { prepare(hands, scan) } else { announce() }
    }

    /// Leaving the screen: what was recorded is kept, an empty folder is not.
    func close() {
        closed = true
        light.stop()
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

    private func announce(after news: String = "") {
        status = news.isEmpty ? pose.hint : news + "\n" + pose.hint
        say(pose.spoken)
    }

    private func say(_ text: String) {
        speech.stopSpeaking(at: .immediate)
        let u = AVSpeechUtterance(string: text)
        u.voice = AVSpeechSynthesisVoice(language: "th-TH")
        u.rate = 0.52
        speech.speak(u)
    }

    /// The recording's folder and the engine page that will measure it; nil when there is no room for it.
    private func begin() -> EngineBridge? {
        do {
            let w = try ScanWriter(root: ScanStore.sideRoot)
            // whose hand: the scan's, else the name typed in on the home screen
            let owner = scan.map { People.name(of: $0) } ?? ""
            People.setName(owner.isEmpty ? UserDefaults.standard.string(forKey: "person") ?? "" : owner, of: w.dir)
            writer = w
            let b = EngineBridge(scanDir: w.dir)
            b.live = true
            b.onSide = { [weak self] side in self?.judged(side) }
            return b
        } catch {
            status = "บันทึกไฟล์ไม่ได้: \(error.localizedDescription)"
            return nil
        }
    }

    /// The scan just made shows the flat hand already: let the engine page see whether it will do.
    private func prepare(_ hands: [ScanStore.FlatHand], _ scan: URL) {
        guard let b = begin(), let w = writer else { return }
        phase = .preparing
        status = "กำลังดูมือแบนจากสแกน… เตรียมตั้งมือบนสันมือได้เลย"
        for h in hands { takes["\(h.set) flat"] = h.take }
        w.adopt(hands, from: scan)
        // the page is opened when there is something to read, and measures it as soon as it is loaded
        w.finish(palmUp: true, skipped: [:], extra: FingerSideModel.about) { [weak self] _ in self?.bridge = b }
        DispatchQueue.main.asyncAfter(deadline: .now() + FingerSideModel.prepareTime) { [weak self] in
            guard let self = self, self.phase == .preparing else { return }
            self.prepared(false, "ตรวจภาพจากสแกนไม่ทัน")
        }
    }

    private func prepared(_ good: Bool, _ why: String) {
        plan = FingerSideModel.plan(flat: !good)
        step = 0
        phase = .ready
        announce(after: good ? "ใช้มือแบนจากสแกนแล้ว ไม่ต้องถ่ายซ้ำ" : "มือแบนจากสแกนใช้ไม่ได้ (\(why)) ขอถ่ายท่านี้ก่อน")
    }

    func shoot() {
        guard phase == .ready || phase == .refused else { return }
        if writer == nil {
            guard let b = begin() else { return }
            bridge = b
        }
        takes[key] = (takes[key] ?? -1) + 1
        shots = 0
        kept = false
        status = "ถือนิ่ง ๆ"
        tick.prepare()
        captureFrom = Date().addingTimeInterval(0.5)            // the press itself shakes the phone
        phase = .capturing
    }

    /// Take the pose before this one again.
    func back() {
        guard phase == .ready || phase == .refused, step > 0 else { return }
        step -= 1
        shots = 0
        phase = .ready
        announce()
    }

    /// Without a flat hand no other pose can be judged, so the first one cannot be left out.
    var canSkip: Bool { phase == .refused && (pose.key != "flat" || kept) }

    /// Go on without this take: an earlier good one is used, else a finger that could not be measured gets no thickness from this set.
    func skip() {
        guard canSkip else { return }
        next()
    }

    /// The frames of a pose are saved: let the engine page measure the recording so far.
    private func poseDone() {
        guard let w = writer else { return }
        phase = .checking
        status = "กำลังตรวจ\(pose.title)…"
        let now = step, take = self.take
        unsaved = false
        w.finish(palmUp: true, skipped: [:], extra: FingerSideModel.about) { [weak self] _ in self?.bridge?.run() }
        DispatchQueue.main.asyncAfter(deadline: .now() + FingerSideModel.checkTime) { [weak self] in
            guard let self = self, self.phase == .checking, self.step == now, self.take == take else { return }
            self.next("ตรวจท่าที่แล้วไม่ทัน ดูผลได้ตอนจบ")
        }
    }

    /// The engine page's answer. It can come from an earlier call, so only one about the pose being checked counts.
    private func judged(_ side: SideResult) {
        if phase == .preparing {
            let flats = side.poses.filter { $0.pose == "flat" }
            guard let first = flats.first else { return }
            prepared(flats.contains { $0.ok || $0.kept?.ok == true }, first.why.components(separatedBy: " · ").first ?? "")
            return
        }
        guard phase == .checking,
              let mine = side.poses.first(where: { $0.pose == pose.key && $0.set == setNumber && $0.take == take }) else { return }
        if mine.ok {
            let sizes = FingerSideModel.names.compactMap { f in mine.sizes[f.key].map { String(format: "\(f.name) %.1f มม.", $0) } }
            next(sizes.isEmpty ? "ผ่าน" : "ผ่าน: \(sizes.joined(separator: " · ")) ใกล้ปลายนิ้ว")
        } else {
            kept = mine.kept?.ok ?? false
            phase = .refused
            // the owner once took one pose 32 times: after the third try say that it can be left out
            status = mine.why + (kept ? "\nภาพครั้งก่อนที่ผ่านแล้วยังใช้อยู่ กดข้ามท่านี้ได้" : take >= 2 && canSkip ? "\nลองแล้ว \(take + 1) ครั้ง กดข้ามท่านี้ได้ ภาพทุกครั้งเก็บไว้แล้ว" : "")
            UINotificationFeedbackGenerator().notificationOccurred(.error)
            say("ยังใช้ไม่ได้ ดูรูปแล้วถ่ายใหม่")
        }
    }

    private func next(_ news: String = "") {
        step += 1
        shots = 0
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        if step >= plan.count {
            finish()
        } else {
            phase = .ready
            announce(after: news)
        }
    }

    func finish() {
        guard let w = writer else { return }
        writer = nil
        guard total > 0 else { w.discard(); bridge = nil; phase = .ready; return }
        // everything is written already, and measured: writing it again would only have it measured once more
        guard unsaved else {
            phase = .done
            finishedURL = w.dir
            status = "บันทึกแล้ว ปิดหน้านี้ แล้วแตะรายการบนสุดเพื่อดูผล"
            return
        }
        phase = .saving
        status = "กำลังบันทึก…"
        w.finish(palmUp: true, skipped: [:], extra: FingerSideModel.about) { [weak self] url in
            withExtendedLifetime(w) {}                          // the writer works only while someone holds it
            guard let self = self else { return }
            self.phase = .done
            self.finishedURL = url
            self.status = url == nil ? "บันทึกไม่สำเร็จ" : "บันทึกแล้ว ปิดหน้านี้ แล้วแตะรายการบนสุดเพื่อดูผล"
        }
    }

    // MARK: per frame

    func session(_ session: ARSession, didUpdate frame: ARFrame) {
        let t = frame.timestamp
        guard !busy, t - lastTime >= 0.1 else { return }
        lastTime = t
        light.look(at: t, saving: phase == .capturing)
        let d = FingerSideModel.centreDistance(frame)
        distance = d
        guard phase == .capturing, Date() >= captureFrom, viewportSize.width > 0 else { return }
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
        let r = FingerSideModel.box(in: vs, wide: pose.wide)
        let corners = [CGPoint(x: r.minX, y: r.minY), CGPoint(x: r.maxX, y: r.minY), CGPoint(x: r.maxX, y: r.maxY), CGPoint(x: r.minX, y: r.maxY)]
        let box: [[Double]] = corners.map {
            let p = CGPoint(x: $0.x / vs.width, y: $0.y / vs.height).applying(toImage)
            return [Double(p.x * W), Double(p.y * H)]
        }
        let now = step
        var steady = false
        if case .normal = frame.camera.trackingState { steady = true }
        let about: [String: Any] = ["pose": pose.key, "set": setNumber, "take": take, "box": box, "dist": dist, "tracking": steady]
        visionQueue.async { [weak self] in
            let found = FingerSideModel.handPoints(image, W, H)
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.busy = false
                guard self.phase == .capturing, self.step == now, let w = self.writer else { return }
                var entry = about
                entry["lmc"] = found
                let sure = found.count == 21 && found.allSatisfy { $0[2] > 0.3 }
                let hand = sure ? found.map { CGPoint(x: $0[0], y: $0[1]) } : []
                guard w.add(frame: frame, hand: hand, round: self.setNumber, extra: entry) else { return }
                self.total += 1
                self.unsaved = true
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

    /// Where the finger (wide: the hand) goes on screen. At 30 cm the screen is about 18 cm across the table.
    static func box(in size: CGSize, wide: Bool) -> CGRect {
        let w = size.width * (wide ? 0.86 : 0.40), h = size.height * (wide ? 0.56 : 0.32)
        return CGRect(x: (size.width - w) / 2, y: size.height * (wide ? 0.24 : 0.30), width: w, height: h)
    }
}

/// The camera screen: the pose to make, a frame for the finger, one button per pose at the bottom left (the phone is
/// in the left hand, as in ScanView).
struct FingerSideCamera: View {
    @StateObject private var model: FingerSideModel
    @Environment(\.dismiss) private var dismiss
    private let onDone: (() -> Void)?

    /// scan: whose rounds serve as the flat hand. onDone: called when all poses are taken, then the screen closes by itself.
    init(scan: URL?, onDone: (() -> Void)? = nil) {
        _model = StateObject(wrappedValue: FingerSideModel(scan: scan))
        self.onDone = onDone
    }

    var body: some View {
        ZStack {
            // the engine page, measuring out of sight; it must be on screen, or iOS may put it to sleep
            if let bridge = model.bridge {
                EngineWebView(scanDir: bridge.scanDir, bridge: bridge)
                    .frame(width: 2, height: 2)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            ARCameraView(session: model.session) { size in model.viewportSize = size }
                .ignoresSafeArea()
            if model.phase != .done {
                Canvas { ctx, size in
                    let r = FingerSideModel.box(in: size, wide: model.pose.wide)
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
                HStack(alignment: .bottom) {
                    controls
                    Spacer()
                    pictures
                }
            }
            .padding()
        }
        .onAppear { model.open() }
        .onDisappear { model.close() }
        .onChange(of: model.phase) { _, phase in
            guard phase == .done, !model.closed, let onDone = onDone else { return }
            onDone()
            dismiss()
        }
    }

    /// The pose to make; after a refused side pose also the usual mistake.
    @ViewBuilder private var pictures: some View {
        if model.phase == .ready || model.phase == .refused {
            VStack(spacing: 8) {
                if model.phase == .refused && model.pose.left {
                    PosePicture(name: "nail", right: false).frame(width: 96)
                }
                PosePicture(name: model.pose.picture, right: true).frame(width: 96)
            }
            .allowsHitTesting(false)
        }
    }

    private var hud: some View {
        VStack(alignment: .leading, spacing: 8) {
            if model.phase != .done {
                Text(model.phase == .preparing ? "ความอ้วนนิ้ว" : "\(model.pose.title) · ท่า \(model.poseNumber)/\(model.posesInSet) · รอบ \(model.setNumber)/\(FingerSideModel.sets)")
                    .font(.headline)
            }
            Text(model.status)
                .font(.subheadline)
                .foregroundStyle(model.phase == .refused ? .yellow : .white)
                .fixedSize(horizontal: false, vertical: true)
            if model.phase != .done {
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

    private var shootTitle: String {
        switch model.phase {
        case .checking, .preparing: return "กำลังตรวจ…"
        case .refused: return "ถ่ายใหม่"
        default: return "ถ่าย\(model.pose.title)"
        }
    }

    private var controls: some View {
        VStack(alignment: .leading, spacing: 10) {
            side("ปิด", "xmark") { dismiss() }
            if model.phase != .done && model.phase != .saving {
                side(model.torchOn ? "ปิดไฟ" : "ไฟฉาย", model.torchOn ? "flashlight.on.fill" : "flashlight.off.fill") { model.setTorch(!model.torchOn) }
                if model.canSkip {
                    side("ข้ามท่านี้", "forward.end") { model.skip() }
                }
                if model.step > 0 {
                    side("ถ่ายท่าก่อนใหม่", "arrow.counterclockwise") { model.back() }
                        .disabled(model.phase != .ready && model.phase != .refused)
                }
                if model.phase == .ready && model.setNumber > 1 && model.poseNumber == 1 {
                    side("จบที่ \(model.setNumber - 1) รอบ", "checkmark") { model.finish() }
                }
                Button {
                    model.shoot()
                } label: {
                    Text(shootTitle).frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .disabled(model.phase != .ready && model.phase != .refused)
            }
        }
        .frame(width: 190)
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

/// One drawing of a pose, marked right or wrong.
struct PosePicture: View {
    let name: String
    let right: Bool

    var body: some View {
        Image(uiImage: UIImage(named: "pose-\(name).png") ?? UIImage())
            .resizable()
            .scaledToFit()
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(right ? Color.green : Color.red, lineWidth: 3))
            .overlay(alignment: .topTrailing) {
                Image(systemName: right ? "checkmark.circle.fill" : "xmark.circle.fill")
                    .font(.title3)
                    .foregroundStyle(Color.white, right ? Color.green : Color.red)
                    .padding(5)
            }
            .accessibilityLabel(right ? "ท่าที่ถูก" : "ท่าที่ผิด")
    }
}

/// Home screen: the recordings kept so far, what to do, and the camera screen (usually reached from a scan's result).
struct FingerSideView: View {
    @State private var showCamera = false
    @State private var saved: [URL] = []
    @StateObject private var unmeasured = SideCatchUp()    // recordings left without their result, or measured by another version
    @AppStorage("person") private var person = ""          // typed in on the home screen
    private let supported = ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth)
    private var name: String { People.clean(person) }

    var body: some View {
        List {
            Section {
                HStack(alignment: .top, spacing: 16) {
                    VStack(spacing: 6) {
                        PosePicture(name: "left-index", right: true)
                        Text("นิ้วที่วัดชี้ไปทางซ้าย เห็นด้านข้างนิ้ว")
                    }
                    VStack(spacing: 6) {
                        PosePicture(name: "nail", right: false)
                        Text("เห็นเล็บเต็ม ได้ความกว้าง ไม่ใช่ความหนา")
                    }
                }
                .font(.footnote)
                .multilineTextAlignment(.center)
                Label("โต๊ะสีอะไรก็ได้ที่ต่างจากสีมือชัด ๆ (สีเข้มแม่นที่สุด) แสงสว่าง ถือมือถือด้วยมือซ้ายเหนือมือขวาราว 30 ซม. ให้ขนานโต๊ะ", systemImage: "1.circle")
                Label("ท่าเดียวกัน 4 นิ้ว: ตั้งมือบนสันมือ ให้นิ้วที่แอปบอกชี้ไปทางซ้ายนิ้วเดียว นิ้วอื่นชี้ขึ้น จากนั้นเป็นท่านิ้วโป้งกับหลังมือ ให้มืออยู่ในกรอบ", systemImage: "2.circle")
                Label("กดปุ่มถ่ายแล้วค้างไว้ราว 2 วินาที แอปจะตรวจทันที ถ้าท่าไม่ถูกจะให้ถ่ายใหม่", systemImage: "3.circle")
                Label("รอบแรก \(FingerSideModel.poses.count - 1) ท่า รอบสอง \(FingerSideModel.poses.count - 2) ท่า เพื่อดูว่าได้ค่าเดิมไหม ท่ามือแบนใช้ภาพจากสแกนล่าสุดของคนเดียวกัน", systemImage: "4.circle")
            } header: {
                Text("วัดความอ้วนนิ้ว")
            } footer: {
                Text(supported ? "ความหนาที่ได้จะไปอยู่ในผลสแกนของคนเดียวกัน แทนค่าที่ประมาณจากความกว้าง · ภาพเก็บไว้ในเครื่องนี้" : "เครื่องนี้ไม่มี LiDAR ใช้หน้านี้ไม่ได้")
            }
            .font(.subheadline)
            Section {
                Button {
                    unmeasured.stop()                      // the camera screen has a page of its own
                    showCamera = true
                } label: {
                    Label(name.isEmpty ? "ใส่ชื่อเจ้าของมือในหน้าแรกก่อน" : "เริ่มถ่ายมือของ \(name)", systemImage: "camera").font(.headline)
                }
                .disabled(!supported || name.isEmpty)
            }
            Section("ที่บันทึกไว้") {
                if saved.isEmpty { Text("ยังไม่มี").foregroundStyle(.secondary) }
                ForEach(saved, id: \.self) { url in
                    NavigationLink {
                        ResultView(scanURL: url)
                    } label: {
                        VStack(alignment: .leading) {
                            Text(url.lastPathComponent.replacingOccurrences(of: "_", with: " ")).font(.body.monospacedDigit())
                            if !People.name(of: url).isEmpty { Text(People.name(of: url)).font(.caption).foregroundStyle(.secondary) }
                        }
                    }
                }
                .onDelete { idx in
                    for i in idx { try? FileManager.default.removeItem(at: saved[i]) }
                    reload()
                }
            }
        }
        .background { SideCatchUpPage(work: unmeasured) }
        .navigationTitle("ความอ้วนนิ้ว")
        .onAppear(perform: reload)
        .onDisappear { unmeasured.stop() }
        .fullScreenCover(isPresented: $showCamera, onDismiss: {
            reload()
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { reload() }   // the last frames may still be saving
        }) {
            FingerSideCamera(scan: ScanStore.newestScan(of: name))
        }
    }

    private func reload() {
        saved = ScanStore.list(in: ScanStore.sideRoot)
        unmeasured.start()
    }
}
