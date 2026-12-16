import Foundation
import ARKit
import Vision
import AVFoundation
import SwiftUI

/// Where the phone is, seen from the hand. Thickness needs views from the thumb side and the little-finger side.
enum Zone: Int, CaseIterable, Identifiable {
    case center, thumb, little, fingers, wrist
    var id: Int { rawValue }
    var title: String {
        switch self {
        case .center: return "ตรงกลาง"
        case .thumb: return "ฝั่งนิ้วโป้ง"
        case .little: return "ฝั่งนิ้วก้อย"
        case .fingers: return "ฝั่งปลายนิ้ว"
        case .wrist: return "ฝั่งข้อมือ"
        }
    }
    /// Frames wanted before the scan counts as complete, and the most kept.
    var need: Int { switch self { case .center: return 4; case .thumb, .little: return 5; case .fingers, .wrist: return 2 } }
    var cap: Int { switch self { case .center: return 8; case .thumb, .little: return 12; case .fingers, .wrist: return 5 } }
    /// Smallest camera tilt (degrees) that counts for this zone.
    var minTilt: Double { switch self { case .center: return 0; case .thumb, .little: return 18; case .fingers, .wrist: return 12 } }
    var hint: String {
        switch self {
        case .center: return "ถือมือถือตรงเหนือมือ ห่างราว 30 ซม."
        case .thumb: return "เลื่อนมือถือไปทางนิ้วโป้ง แล้วหันกล้องกลับมาที่มือ"
        case .little: return "เลื่อนมือถือไปทางนิ้วก้อย แล้วหันกล้องกลับมาที่มือ"
        case .fingers: return "เลื่อนมือถือไปทางปลายนิ้ว แล้วหันกล้องกลับมาที่มือ"
        case .wrist: return "เลื่อนมือถือไปทางข้อมือ แล้วหันกล้องกลับมาที่มือ"
        }
    }
}

final class ScanModel: NSObject, ObservableObject, ARSessionDelegate {
    let session = ARSession()
    let palmUp: Bool

    @Published var points: [CGPoint] = []          // 21 hand points in view coordinates
    @Published var message = "วางมือให้อยู่ในกรอบ แล้วถือมือถือเหนือมือ 30–35 ซม."
    @Published var tilt: Double = 0
    @Published var zone: Zone? = nil
    @Published var counts: [Zone: Int] = [:]
    @Published var saved = 0
    @Published var scanning = false
    @Published var handReady = false
    @Published var finishedURL: URL? = nil
    @Published var torchOn = false
    @Published var supported = ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth)

    var viewportSize: CGSize = .zero
    private var busy = false
    private var lastTime: TimeInterval = 0
    private let visionQueue = DispatchQueue(label: "scan.vision", qos: .userInitiated)
    private var writer: ScanWriter?
    private var lastSaveTime: TimeInterval = 0

    static let jointOrder: [VNHumanHandPoseObservation.JointName] = [
        .wrist, .thumbCMC, .thumbMP, .thumbIP, .thumbTip,
        .indexMCP, .indexPIP, .indexDIP, .indexTip,
        .middleMCP, .middlePIP, .middleDIP, .middleTip,
        .ringMCP, .ringPIP, .ringDIP, .ringTip,
        .littleMCP, .littlePIP, .littleDIP, .littleTip,
    ]

    init(palmUp: Bool) {
        self.palmUp = palmUp
        super.init()
        session.delegate = self
    }

    // MARK: session

    func run() {
        guard supported else { message = "เครื่องนี้ไม่มี LiDAR ใช้แอปนี้ไม่ได้"; return }
        let config = ARWorldTrackingConfiguration()
        config.frameSemantics = [.sceneDepth]
        config.planeDetection = [.horizontal]
        session.run(config, options: [.resetTracking, .removeExistingAnchors])
    }

    func pause() {
        setTorch(false)
        session.pause()
    }

    func setTorch(_ on: Bool) {
        guard let device = AVCaptureDevice.default(for: .video), device.hasTorch else { return }
        do {
            try device.lockForConfiguration()
            device.torchMode = on ? .on : .off
            device.unlockForConfiguration()
            torchOn = on
        } catch {
            torchOn = false
        }
    }

    // MARK: scan control

    func start() {
        guard !scanning else { return }
        do { writer = try ScanWriter() } catch { message = "บันทึกไฟล์ไม่ได้: \(error.localizedDescription)"; return }
        counts = [:]
        saved = 0
        scanning = true
        message = Zone.center.hint
    }

    func cancel() {
        scanning = false
        writer?.discard()
        writer = nil
    }

    func finish() {
        guard scanning, let w = writer else { return }
        scanning = false
        message = "กำลังบันทึก…"
        w.finish(palmUp: palmUp) { [weak self] url in
            guard let self = self else { return }
            if let url = url { self.finishedURL = url } else { self.message = "ยังไม่มีเฟรมที่ใช้ได้ ลองสแกนใหม่" }
            self.writer = nil
        }
    }

    var complete: Bool { Zone.allCases.allSatisfy { (counts[$0] ?? 0) >= $0.need } }

    // MARK: per frame

    func session(_ session: ARSession, didUpdate frame: ARFrame) {
        let t = frame.timestamp
        guard !busy, t - lastTime >= 0.12, viewportSize.width > 0 else { return }
        busy = true
        lastTime = t
        let image = frame.capturedImage
        let W = CGFloat(CVPixelBufferGetWidth(image)), H = CGFloat(CVPixelBufferGetHeight(image))
        let display = frame.displayTransform(for: .portrait, viewportSize: viewportSize)
        visionQueue.async { [weak self] in
            let hand = ScanModel.detectHand(image, W, H)
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.handle(frame: frame, hand: hand, W: W, H: H, display: display)
                self.busy = false
            }
        }
    }

    static func detectHand(_ buffer: CVPixelBuffer, _ W: CGFloat, _ H: CGFloat) -> [CGPoint]? {
        let request = VNDetectHumanHandPoseRequest()
        request.maximumHandCount = 1
        let handler = VNImageRequestHandler(cvPixelBuffer: buffer, orientation: .up, options: [:])
        do { try handler.perform([request]) } catch { return nil }
        guard let obs = request.results?.first, let pts = try? obs.recognizedPoints(.all) else { return nil }
        var out: [CGPoint] = []
        for name in jointOrder {
            guard let p = pts[name], p.confidence > 0.3 else { return nil }
            out.append(CGPoint(x: p.location.x * W, y: (1 - p.location.y) * H))   // Vision: origin bottom-left
        }
        return out
    }

    private func handle(frame: ARFrame, hand: [CGPoint]?, W: CGFloat, H: CGFloat, display: CGAffineTransform) {
        guard let hand = hand else {
            points = []
            handReady = false
            zone = nil
            message = scanning ? "ไม่เห็นมือ ให้เห็นทั้งมือและข้อมือ" : "วางมือให้อยู่ในกรอบ ให้เห็นทั้งมือและข้อมือ"
            return
        }
        let vs = viewportSize
        points = hand.map { p in
            let n = CGPoint(x: p.x / W, y: p.y / H).applying(display)
            return CGPoint(x: n.x * vs.width, y: n.y * vs.height)
        }
        let margin: CGFloat = 0.01
        func inFrame(_ p: CGPoint) -> Bool { p.x > W * margin && p.x < W * (1 - margin) && p.y > H * margin && p.y < H * (1 - margin) }
        let inside = hand.allSatisfy(inFrame)
        // The wrist crease can be 2-3 cm past the tracker's wrist point (further in dim light), so that stretch of
        // the wrist has to be in view as well: about 45% of the wrist-to-knuckle distance beyond the wrist point.
        let wristPt = hand[0], knuckle = hand[9]
        let wristInView = inFrame(CGPoint(x: wristPt.x + (wristPt.x - knuckle.x) * 0.45, y: wristPt.y + (wristPt.y - knuckle.y) * 0.45))
        let straight = ScanModel.bendDegrees(hand) <= 30
        let guide = guidance(frame: frame, hand: hand, W: W, H: H)
        tilt = guide?.tilt ?? 0
        zone = guide?.zone
        handReady = inside && wristInView && straight

        if !scanning {
            if !inside { message = "ให้เห็นทั้งมือและข้อมือในจอ" }
            else if !wristInView { message = "เลื่อนกล้องไปทางแขนอีกนิด ให้เห็นข้อมือและแขนช่วงสั้น ๆ" }
            else if !straight { message = "เหยียดนิ้วให้ตรง แนบโต๊ะ" }
            else if guide == nil { message = "ส่ายมือถือช้า ๆ ให้ระบบเห็นพื้นโต๊ะ" }
            else { message = "พร้อมแล้ว กด เริ่มสแกน" }
            return
        }
        guard inside else { message = "ให้เห็นทั้งมือและข้อมือในจอ"; return }
        guard wristInView else { message = "เลื่อนกล้องไปทางแขนอีกนิด ให้เห็นข้อมือและแขนช่วงสั้น ๆ"; return }
        guard straight else { message = "เหยียดนิ้วให้ตรง และให้มือนิ่ง"; return }
        guard case .normal = frame.camera.trackingState else { message = "ขยับมือถือช้าลง"; return }
        guard let g = guide else { message = "ส่ายมือถือช้า ๆ ให้ระบบเห็นพื้นโต๊ะ"; return }
        if let lift = palmHeight(frame: frame, hand: hand, W: W, H: H), lift > 0.06 {
            message = String(format: "วางมือให้แนบโต๊ะ ตอนนี้มือลอยราว %.0f ซม. และอย่าพลิกมือระหว่างสแกน", Double(lift - 0.03) * 100)
            return
        }

        if let z = g.zone, let w = writer, (counts[z] ?? 0) < z.cap, w.inFlight < 2, frame.timestamp - lastSaveTime > 0.25 {
            if w.add(frame: frame, hand: hand) {
                counts[z, default: 0] += 1
                saved += 1
                lastSaveTime = frame.timestamp
            }
        }
        if complete { finish(); return }
        // next instruction: first zone that still needs frames
        if let next = Zone.allCases.first(where: { (counts[$0] ?? 0) < $0.need }) {
            if g.zoneRaw == next && g.tilt < next.minTilt {
                message = next.hint + String(format: " (เอียงอีก %.0f°)", next.minTilt - g.tilt)
            } else {
                message = next.hint
            }
        }
    }

    struct Guide { let tilt: Double; let zone: Zone?; let zoneRaw: Zone }

    /// Camera position relative to the hand on the table, from ARKit raycasts onto the table plane.
    private func guidance(frame: ARFrame, hand: [CGPoint], W: CGFloat, H: CGFloat) -> Guide? {
        func world(_ p: CGPoint) -> simd_float3? {
            let q = frame.raycastQuery(from: CGPoint(x: p.x / W, y: p.y / H), allowing: .estimatedPlane, alignment: .horizontal)
            guard let r = session.raycast(q).first else { return nil }
            let c = r.worldTransform.columns.3
            return simd_float3(c.x, c.y, c.z)
        }
        let centre2 = CGPoint(x: (hand[0].x + hand[5].x + hand[9].x + hand[13].x + hand[17].x) / 5,
                              y: (hand[0].y + hand[5].y + hand[9].y + hand[13].y + hand[17].y) / 5)
        guard let C = world(centre2), let A = world(hand[0]), let B = world(hand[9]), let T = world(hand[2]) else { return nil }
        let c4 = frame.camera.transform.columns.3
        let cam = simd_float3(c4.x, c4.y, c4.z)
        let up = simd_float3(0, 1, 0)
        let v = cam - C
        let height = simd_dot(v, up)
        guard height > 0.05 else { return nil }
        let hvec = v - up * height
        let tilt = Double(atan2(simd_length(hvec), height)) * 180 / .pi
        var u = B - A
        u -= up * simd_dot(u, up)
        guard simd_length(u) > 1e-4 else { return nil }
        u = simd_normalize(u)
        var s = simd_cross(up, u)
        if simd_dot(T - A, s) < 0 { s = -s }                  // s points to the thumb side
        let raw: Zone
        if tilt < 8 { raw = .center }
        else {
            let phi = Double(atan2(simd_dot(hvec, s), simd_dot(hvec, u))) * 180 / .pi
            if abs(phi) <= 45 { raw = .fingers }
            else if phi > 45 && phi < 135 { raw = .thumb }
            else if phi < -45 && phi > -135 { raw = .little }
            else { raw = .wrist }
        }
        let ok = raw == .center || tilt >= raw.minTilt
        return Guide(tilt: tilt, zone: ok ? raw : nil, zoneRaw: raw)
    }

    /// Height (metres) of the palm surface above the table: depth at the palm centre against ARKit's estimate of
    /// the table just beyond the fingertips. A lifted or turning hand gives far more than the 3–4 cm of a resting one.
    private func palmHeight(frame: ARFrame, hand: [CGPoint], W: CGFloat, H: CGFloat) -> Float? {
        guard let depth = frame.sceneDepth?.depthMap else { return nil }
        let centre = CGPoint(x: (hand[0].x + hand[5].x + hand[9].x + hand[13].x + hand[17].x) / 5,
                             y: (hand[0].y + hand[5].y + hand[9].y + hand[13].y + hand[17].y) / 5)
        CVPixelBufferLockBaseAddress(depth, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(depth, .readOnly) }
        let dw = CVPixelBufferGetWidth(depth), dh = CVPixelBufferGetHeight(depth), bpr = CVPixelBufferGetBytesPerRow(depth)
        guard let base = CVPixelBufferGetBaseAddress(depth) else { return nil }
        let j = min(dw - 1, max(0, Int(centre.x / W * CGFloat(dw)))), i = min(dh - 1, max(0, Int(centre.y / H * CGFloat(dh))))
        let z = base.advanced(by: i * bpr).assumingMemoryBound(to: Float32.self)[j]
        guard z > 0.1, z < 1.5 else { return nil }
        let k = frame.camera.intrinsics
        let fx = k.columns.0.x, fy = k.columns.1.y, cx = k.columns.2.x, cy = k.columns.2.y
        // ARKit camera space: x right, y up, looking along -z
        let pc = simd_float4((Float(centre.x) - cx) / fx * z, -(Float(centre.y) - cy) / fy * z, -z, 1)
        let palm = frame.camera.transform * pc
        var ys: [Float] = []
        for (a, b) in [(9, 12), (5, 8), (17, 20)] {
            let tip = hand[b], mcp = hand[a]
            let p = CGPoint(x: tip.x + (tip.x - mcp.x) * 0.5, y: tip.y + (tip.y - mcp.y) * 0.5)
            guard p.x > 0, p.y > 0, p.x < W, p.y < H else { continue }
            let q = frame.raycastQuery(from: CGPoint(x: p.x / W, y: p.y / H), allowing: .estimatedPlane, alignment: .horizontal)
            if let r = session.raycast(q).first { ys.append(r.worldTransform.columns.3.y) }
        }
        guard !ys.isEmpty else { return nil }
        let table = ys.sorted()[ys.count / 2]
        return palm.y - table
    }

    /// Largest bend (degrees) between the first and the last part of the four fingers, as in the web page.
    static func bendDegrees(_ lm: [CGPoint]) -> Double {
        var worst = 0.0
        for id in [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]] {
            let a = CGPoint(x: lm[id[1]].x - lm[id[0]].x, y: lm[id[1]].y - lm[id[0]].y)
            let b = CGPoint(x: lm[id[3]].x - lm[id[1]].x, y: lm[id[3]].y - lm[id[1]].y)
            let la = hypot(a.x, a.y), lb = hypot(b.x, b.y)
            guard la > 0, lb > 0 else { continue }
            let c = max(-1, min(1, (a.x * b.x + a.y * b.y) / (la * lb)))
            worst = max(worst, Double(acos(c)) * 180 / .pi)
        }
        return worst
    }
}
