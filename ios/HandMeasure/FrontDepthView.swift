import SwiftUI
import UIKit
import AVFoundation
import Vision
import CoreImage
import CoreMotion
import ImageIO

/// EXPERIMENT: finger thickness from the front (Face ID) TrueDepth camera. The rear LiDAR is far too coarse for
/// fingers (checked 2026-12-19: 1.8-3.3 mm scan-to-scan on finger heights), while TrueDepth measures close objects
/// much more finely. Palm up, the back of each finger lies on the table, so the height of its top above the table is
/// its thickness. The phone is held screen down over the hand, so the user cannot see the screen: guidance is spoken
/// and felt. This screen only records frames (colour JPEG, Float32 depth in metres, the camera calibration, the 21
/// hand points) to Documents/FrontScans/<date>/ for checking on a computer; nothing is measured on the phone yet.
final class FrontDepthModel: NSObject, ObservableObject, AVCaptureDataOutputSynchronizerDelegate {
    static let target = 30                          // frames to record
    static let near = 0.20, far = 0.34              // palm distance accepted (metres)

    @Published var status = "กด เริ่ม แล้วคว่ำหน้าจอลงเหนือมือ"
    @Published var saved = 0
    @Published var running = false
    @Published var savedName: String?

    private let session = AVCaptureSession()
    private let videoOut = AVCaptureVideoDataOutput()
    private let depthOut = AVCaptureDepthDataOutput()
    private var sync: AVCaptureDataOutputSynchronizer?
    private let sessionQueue = DispatchQueue(label: "front.session")
    private let dataQueue = DispatchQueue(label: "front.data", qos: .userInitiated)
    private let writeQueue = DispatchQueue(label: "front.write", qos: .userInitiated)
    private let motion = CMMotionManager()
    private let speech = AVSpeechSynthesizer()
    private let ci = CIContext()
    private let tick = UIImpactFeedbackGenerator(style: .light)
    private var configured = false
    private var generation = 0                      // main thread: counts starts
    private var liveGeneration = 0                  // sessionQueue: the start still wanted; stop() sets it to 0

    // touched on dataQueue only
    private var lastLook = 0.0, lastSave = 0.0, count = 0, inFlight = 0, active = false
    private var dir: URL?
    private var calib: [String: Any]?
    private var imageW = 0, imageH = 0, depthW = 0, depthH = 0
    private var entries: [[String: Any]] = []      // touched on writeQueue only
    // touched on the main thread only
    private var lastSaid = Date.distantPast, lastPhrase = ""

    func start() {
        guard !running else { return }
        running = true
        saved = 0
        savedName = nil
        status = "คว่ำหน้าจอลง ถือเหนือฝ่ามือ สูงราว 25–30 ซม."
        UIApplication.shared.isIdleTimerDisabled = true
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .voicePrompt, options: [.duckOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
        say("คว่ำจอลง ถือเหนือฝ่ามือ", force: true)
        if motion.isDeviceMotionAvailable { motion.deviceMotionUpdateInterval = 0.1; motion.startDeviceMotionUpdates() }
        let fmt = DateFormatter()
        fmt.locale = Locale(identifier: "en_US_POSIX")
        fmt.dateFormat = "yyyy-MM-dd_HH-mm-ss"
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let d = docs.appendingPathComponent("FrontScans", isDirectory: true).appendingPathComponent(fmt.string(from: Date()), isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        // The permission answer can come back after the user pressed หยุด or left the screen (Hermes review
        // 2026-12-19): only the start still wanted may configure and run the camera.
        generation += 1
        let gen = generation
        sessionQueue.async { self.liveGeneration = gen }
        AVCaptureDevice.requestAccess(for: .video) { ok in
            guard ok else { DispatchQueue.main.async { self.failStart("ไม่ได้รับอนุญาตให้ใช้กล้อง", gen, d) }; return }
            self.sessionQueue.async {
                guard self.liveGeneration == gen else { return }
                if !self.configured && !self.configure() {
                    DispatchQueue.main.async { self.failStart("เครื่องนี้ใช้กล้องหน้าวัดความลึกไม่ได้", gen, d) }
                    return
                }
                self.dataQueue.sync {
                    self.dir = d; self.count = 0; self.lastSave = 0; self.lastLook = 0; self.calib = nil; self.active = true
                }
                self.writeQueue.sync { self.entries = [] }
                self.session.startRunning()
            }
        }
    }

    // A start that could not open the camera: undo what start() turned on, as stop() does, and drop the empty folder
    // (Hermes review 2026-12-19: the screen stayed awake and motion updates kept running).
    private func failStart(_ message: String, _ gen: Int, _ folder: URL) {
        guard gen == generation else { return }     // a newer start owns the screen (and maybe a folder of that name)
        if running { status = message; endRun() }
        sessionQueue.async { if self.liveGeneration == gen { self.liveGeneration = 0 } }
        try? FileManager.default.removeItem(at: folder)
    }

    // what start() turned on in the app: back to normal (a method named after NSObject's -release would clash)
    private func endRun() {
        running = false
        UIApplication.shared.isIdleTimerDisabled = false
        motion.stopDeviceMotionUpdates()
    }

    func stop() {
        guard running else { return }
        endRun()
        sessionQueue.async {
            self.liveGeneration = 0
            self.session.stopRunning()
            self.dataQueue.sync { self.active = false }
            self.finish()
        }
    }

    private func configure() -> Bool {
        guard let device = AVCaptureDevice.default(.builtInTrueDepthCamera, for: .video, position: .front),
              let input = try? AVCaptureDeviceInput(device: device) else { return false }
        session.beginConfiguration()
        session.sessionPreset = .vga640x480
        guard session.canAddInput(input) else { session.commitConfiguration(); return false }
        session.addInput(input)
        videoOut.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: Int(kCVPixelFormatType_32BGRA)]
        videoOut.alwaysDiscardsLateVideoFrames = true
        guard session.canAddOutput(videoOut) else { session.commitConfiguration(); return false }
        session.addOutput(videoOut)
        depthOut.isFilteringEnabled = false                       // raw depth: no hole filling or smoothing
        depthOut.alwaysDiscardsLateDepthData = true
        guard session.canAddOutput(depthOut) else { session.commitConfiguration(); return false }
        session.addOutput(depthOut)
        depthOut.connection(with: .depthData)?.isEnabled = true
        // the finest depth format, depth (metres) preferred over disparity
        let kinds: [OSType] = [kCVPixelFormatType_DepthFloat32, kCVPixelFormatType_DepthFloat16, kCVPixelFormatType_DisparityFloat32, kCVPixelFormatType_DisparityFloat16]
        let formats = device.activeFormat.supportedDepthDataFormats.filter { kinds.contains(CMFormatDescriptionGetMediaSubType($0.formatDescription)) }
        let width = { (f: AVCaptureDevice.Format) in CMVideoFormatDescriptionGetDimensions(f.formatDescription).width }
        let isDepth = { (f: AVCaptureDevice.Format) in CMFormatDescriptionGetMediaSubType(f.formatDescription) == kCVPixelFormatType_DepthFloat32 || CMFormatDescriptionGetMediaSubType(f.formatDescription) == kCVPixelFormatType_DepthFloat16 }
        if let best = formats.max(by: { (width($0), isDepth($0) ? 1 : 0) < (width($1), isDepth($1) ? 1 : 0) }) {
            do { try device.lockForConfiguration(); device.activeDepthDataFormat = best; device.unlockForConfiguration() } catch {}
        }
        session.commitConfiguration()
        let s = AVCaptureDataOutputSynchronizer(dataOutputs: [videoOut, depthOut])
        s.setDelegate(self, queue: dataQueue)
        sync = s
        configured = true
        return true
    }

    func dataOutputSynchronizer(_ synchronizer: AVCaptureDataOutputSynchronizer, didOutput synchronizedDataCollection: AVCaptureSynchronizedDataCollection) {
        guard active,
              let vd = synchronizedDataCollection.synchronizedData(for: videoOut) as? AVCaptureSynchronizedSampleBufferData, !vd.sampleBufferWasDropped,
              let dd = synchronizedDataCollection.synchronizedData(for: depthOut) as? AVCaptureSynchronizedDepthData, !dd.depthDataWasDropped,
              let pixel = CMSampleBufferGetImageBuffer(vd.sampleBuffer) else { return }
        let t = CMSampleBufferGetPresentationTimeStamp(vd.sampleBuffer).seconds
        guard t - lastLook >= 0.1 else { return }
        lastLook = t
        let W = CGFloat(CVPixelBufferGetWidth(pixel)), H = CGFloat(CVPixelBufferGetHeight(pixel))
        guard let hand = ScanModel.detectHand(pixel, W, H) else { guide("ไม่เห็นมือ", "ไม่เห็นมือ ให้กล้องหน้าอยู่เหนือฝ่ามือ"); return }
        let m: CGFloat = 0.02
        guard hand.allSatisfy({ $0.x > W * m && $0.x < W * (1 - m) && $0.y > H * m && $0.y < H * (1 - m) }) else {
            guide("ยกขึ้นอีกนิด", "ให้เห็นทั้งมือ ยกโทรศัพท์ขึ้นอีกนิด"); return
        }
        var depthData = dd.depthData
        if depthData.depthDataType != kCVPixelFormatType_DepthFloat32 { depthData = depthData.converting(toDepthDataType: kCVPixelFormatType_DepthFloat32) }
        let (bytes, dw, dh) = copyPixels(depthData.depthDataMap, bytesPerPixel: 4)
        let dist = palmDistance(bytes, dw, dh, hand, W, H)
        let g = motion.deviceMotion?.gravity
        let tilt = g.map { acos(max(-1, min(1, $0.z))) * 180 / .pi }      // 0 when the screen faces straight down
        guard let d = dist else { guide("ไม่เห็นมือ", "อ่านความลึกที่ฝ่ามือไม่ได้"); return }
        if d > FrontDepthModel.far { guide("ลงมาอีกนิด", String(format: "ไกลไป (%.0f ซม.) ลงมาอีกนิด", d * 100)); return }
        if d < FrontDepthModel.near { guide("ยกขึ้นอีกนิด", String(format: "ใกล้ไป (%.0f ซม.) ยกขึ้นอีกนิด", d * 100)); return }
        if let a = tilt, a > 15 { guide("ถือให้ขนานโต๊ะ", String(format: "เอียงอยู่ %.0f° ถือให้ขนานโต๊ะ", a)); return }
        guard t - lastSave >= 0.15, inFlight < 2, let dir = dir else { return }
        lastSave = t
        if calib == nil, let c = depthData.cameraCalibrationData {
            let k = c.intrinsicMatrix
            var cal: [String: Any] = ["K": [k.columns.0.x, k.columns.1.y, k.columns.2.x, k.columns.2.y].map { Double($0) },
                                      "refW": Double(c.intrinsicMatrixReferenceDimensions.width), "refH": Double(c.intrinsicMatrixReferenceDimensions.height),
                                      "distCenter": [Double(c.lensDistortionCenter.x), Double(c.lensDistortionCenter.y)],
                                      "pixelSize": Double(c.pixelSize),
                                      "absolute": depthData.depthDataAccuracy == .absolute, "filtered": depthData.isDepthDataFiltered]
            if let lut = c.lensDistortionLookupTable { cal["lut"] = lut.withUnsafeBytes { Array($0.bindMemory(to: Float.self)).map { Double($0) } } }
            if let lut = c.inverseLensDistortionLookupTable { cal["invLut"] = lut.withUnsafeBytes { Array($0.bindMemory(to: Float.self)).map { Double($0) } } }
            calib = cal
        }
        imageW = Int(W); imageH = Int(H); depthW = dw; depthH = dh
        let name = String(format: "%03d", count)
        count += 1
        inFlight += 1
        let lm: [[Double]] = hand.map { [Double($0.x), Double($0.y)] }
        let n = count
        writeQueue.async {
            let img = CIImage(cvPixelBuffer: pixel)
            let space = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
            let opts: [CIImageRepresentationOption: Any] = [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): 0.95]
            if let jpg = self.ci.jpegRepresentation(of: img, colorSpace: space, options: opts) {
                try? jpg.write(to: dir.appendingPathComponent("f\(name).jpg"))
                try? bytes.write(to: dir.appendingPathComponent("d\(name).bin"))
                var e: [String: Any] = ["jpg": "f\(name).jpg", "depth": "d\(name).bin", "lm": lm, "t": t, "dist": d]
                if let a = tilt { e["tilt"] = a }
                self.entries.append(e)
            }
            self.dataQueue.async { self.inFlight -= 1 }
        }
        DispatchQueue.main.async {
            self.saved = n
            self.tick.impactOccurred()
            self.status = "เก็บได้ \(n)/\(FrontDepthModel.target) ภาพ ถือนิ่ง ๆ"
            if n >= FrontDepthModel.target {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                self.say("เสร็จแล้ว", force: true)
                self.stop()
            }
        }
        if n >= FrontDepthModel.target { active = false }
    }

    /// Median depth (metres) at the palm: the wrist, the four knuckles and points between them and the palm centre.
    private func palmDistance(_ bytes: Data, _ dw: Int, _ dh: Int, _ hand: [CGPoint], _ W: CGFloat, _ H: CGFloat) -> Double? {
        let ids = [0, 5, 9, 13, 17]
        let cx = ids.reduce(CGFloat(0)) { $0 + hand[$1].x } / 5, cy = ids.reduce(CGFloat(0)) { $0 + hand[$1].y } / 5
        var pts = [CGPoint(x: cx, y: cy)]
        for i in ids { pts.append(CGPoint(x: (hand[i].x + cx) / 2, y: (hand[i].y + cy) / 2)) }
        var v: [Float] = []
        bytes.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
            let f = raw.bindMemory(to: Float.self)
            for p in pts {
                let j = Int(p.x / W * CGFloat(dw)), i = Int(p.y / H * CGFloat(dh))
                guard i >= 0, j >= 0, i < dh, j < dw else { continue }
                let z = f[i * dw + j]
                if z.isFinite && z > 0.05 && z < 2 { v.append(z) }
            }
        }
        guard v.count >= 3 else { return nil }
        return Double(v.sorted()[v.count / 2])
    }

    /// Spoken guidance (at most every 1.6 s, the same phrase at most every 3 s) and the status line.
    private func guide(_ phrase: String, _ text: String) {
        DispatchQueue.main.async {
            self.status = text
            self.say(phrase, force: false)
        }
    }

    private func say(_ s: String, force: Bool) {
        let now = Date()
        if !force {
            if speech.isSpeaking || now.timeIntervalSince(lastSaid) < 1.6 { return }
            if s == lastPhrase && now.timeIntervalSince(lastSaid) < 3 { return }
        }
        lastSaid = now
        lastPhrase = s
        let u = AVSpeechUtterance(string: s)
        u.voice = AVSpeechSynthesisVoice(language: "th-TH")
        u.rate = 0.52
        speech.speak(u)
    }

    private func finish() {
        let info: (URL?, [String: Any]?, Int, Int, Int, Int) = dataQueue.sync { (dir, calib, imageW, imageH, depthW, depthH) }
        guard let dir = info.0 else { return }
        writeQueue.async {
            guard !self.entries.isEmpty else { try? FileManager.default.removeItem(at: dir); return }
            var manifest: [String: Any] = [
                "version": 1, "camera": "truedepth", "palmUp": true, "device": "iPhone",
                "image": ["w": info.2, "h": info.3], "depth": ["w": info.4, "h": info.5, "unit": "m"],
                "frames": self.entries,
            ]
            if let c = info.1 { manifest["calib"] = c }
            if let data = try? JSONSerialization.data(withJSONObject: manifest, options: []) {
                try? data.write(to: dir.appendingPathComponent("manifest.json"))
            }
            DispatchQueue.main.async { self.savedName = dir.lastPathComponent }
        }
    }
}

struct FrontDepthView: View {
    @StateObject private var model = FrontDepthModel()

    var body: some View {
        List {
            Section {
                Label("หงายมือขวาวางราบบนโต๊ะ แขนท่อนล่างราบ นิ้วเหยียดตรง ห่างกันนิดเดียว", systemImage: "1.circle")
                Label("กด เริ่ม แล้วคว่ำหน้าจอลง ถือโทรศัพท์ตรงเหนือฝ่ามือ ให้กล้องหน้า (ด้านบนจอ) อยู่เหนือกลางฝ่ามือ สูงราว 25–30 ซม.", systemImage: "2.circle")
                Label("ฟังเสียงบอก: ลงมาอีกนิด / ยกขึ้นอีกนิด / ถือให้ขนานโต๊ะ เครื่องสั่นเบา ๆ ทุกภาพที่เก็บได้", systemImage: "3.circle")
                Label("ครบ \(FrontDepthModel.target) ภาพ เครื่องจะสั่นและพูดว่า เสร็จแล้ว", systemImage: "4.circle")
            } header: {
                Text("ทดลอง: ความหนานิ้วด้วยกล้องหน้า")
            } footer: {
                Text("ยังไม่แสดงผลในแอป เก็บไว้ใน Files → Hand Match → FrontScans เพื่อส่งไปวิเคราะห์ในคอม")
            }
            .font(.subheadline)
            Section {
                Text(model.status)
                ProgressView(value: Double(model.saved), total: Double(FrontDepthModel.target))
                Button(model.running ? "หยุด" : "เริ่ม") { if model.running { model.stop() } else { model.start() } }
                    .buttonStyle(.borderedProminent)
                if let name = model.savedName { Text("บันทึกแล้ว: \(name)").font(.footnote.monospacedDigit()) }
            }
        }
        .navigationTitle("กล้องหน้า")
        .onDisappear { model.stop() }
    }
}
