import Foundation
import ARKit
import CoreImage
import ImageIO

/// The version the app shows and writes into every scan, e.g. "8.1" (docs/VERSIONS-TH.md says how good each one is).
/// It is VERSION of web/measure.js, copied into Info.plist by tools/make_engine.py.
enum AppVersion {
    static let now = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "?"
}

/// Where scans live: Documents/Scans/<date>/ (visible in the Files app because UIFileSharingEnabled is on).
enum ScanStore {
    static var root: URL {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        return docs.appendingPathComponent("Scans", isDirectory: true)
    }
    /// Recordings of finger thickness (FingerSideView), kept apart from the scans.
    static var sideRoot: URL { root.deletingLastPathComponent().appendingPathComponent("SideScans", isDirectory: true) }

    static func list(in root: URL = ScanStore.root) -> [URL] {
        let fm = FileManager.default
        guard let items = try? fm.contentsOfDirectory(at: root, includingPropertiesForKeys: [.creationDateKey], options: [.skipsHiddenFiles]) else { return [] }
        return items
            .filter { fm.fileExists(atPath: $0.appendingPathComponent("manifest.json").path) }
            .sorted { $0.lastPathComponent > $1.lastPathComponent }
    }

    /// The finger thickness kept for a person: side.json (written by the engine page) of the side recording with the most
    /// fingers measured, the newest of them when several have as many. The joints seen on the back of the hand are taken from the
    /// newest recording that has them, if that one has none.
    static func side(of person: String) -> Data? {
        guard !person.isEmpty else { return nil }
        var best: Data?
        var most = 0
        var back: Any?
        for dir in list(in: sideRoot) where People.name(of: dir) == person {
            guard let (data, side) = sideResult(dir) else { continue }
            if back == nil { back = object(data)?["back"] }
            guard side.measured.count > most else { continue }
            best = data
            most = side.measured.count
        }
        guard let data = best, let joints = back, var all = object(data), all["back"] == nil else { return best }
        all["back"] = joints
        return (try? JSONSerialization.data(withJSONObject: all)) ?? best
    }

    private static func object(_ data: Data) -> [String: Any]? {
        (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    /// One frame of a scan that stands in for the flat hand of a side recording (FingerSideModel): the set and take it goes into.
    struct FlatHand {
        let set: Int
        let take: Int
        let frame: [String: Any]       // its entry in the scan's manifest.json
    }

    /// The person's newest scan whose rounds can be the flat hand of a thickness recording.
    static func newestScan(of person: String) -> URL? {
        guard !person.isEmpty else { return nil }
        return list().first { People.name(of: $0) == person && !flatHands(of: $0).isEmpty }
    }

    /// The flat hands of a scan: six frames of its first round for set 1, of its second for set 2, each with the last round as
    /// the take before it. (Of the takes of one pose the engine uses the newest it accepts.) Empty for a scan with the back of
    /// the hand up, or from before the rounds.
    static func flatHands(of scan: URL) -> [FlatHand] {
        guard let data = try? Data(contentsOf: scan.appendingPathComponent("manifest.json")),
              let manifest = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              manifest["palmUp"] as? Bool ?? false, let frames = manifest["frames"] as? [[String: Any]] else { return [] }
        var rounds: [Int: [[String: Any]]] = [:]
        for f in frames {
            guard let round = f["round"] as? Int, f["depth"] is String, f["jpg"] is String, (f["lm"] as? [Any])?.count == 21 else { continue }
            rounds[round, default: []].append(f)
        }
        rounds = rounds.filter { $0.value.count >= 6 }
        guard let last = rounds.keys.max() else { return [] }
        var out: [FlatHand] = []
        for set in 1...FingerSideModel.sets where rounds[set] != nil {
            let sources: [Int] = set == last ? [set] : [last, set]
            for take in sources.indices {
                let all: [[String: Any]] = rounds[sources[take]] ?? []
                let step = max(1, all.count / FingerSideModel.perPose)
                for k in 0..<min(all.count, FingerSideModel.perPose) {
                    out.append(FlatHand(set: set, take: take, frame: all[k * step]))
                }
            }
        }
        return out
    }

    /// side.json of a side recording, if this version of the app wrote it. Version 9 made fingers too thick where LiDAR lost
    /// them, so what another version measured is measured again (SideCatchUp) and not used until then.
    private static func sideResult(_ dir: URL) -> (Data, SideResult)? {
        guard let data = try? Data(contentsOf: dir.appendingPathComponent("side.json")),
              let side = try? JSONDecoder().decode(SideResult.self, from: data), side.app == AppVersion.now else { return nil }
        return (data, side)
    }

    /// The side recordings (of one person, or all) whose result is missing, from another version of the app, or older than
    /// their frames: the camera screen was closed, or the app was stopped, before the engine page had measured the last
    /// pose. Newest first, each with the time its frames were saved.
    static func unmeasuredSides(of person: String? = nil) -> [(dir: URL, saved: Date)] {
        func changed(_ file: URL) -> Date? {
            (try? FileManager.default.attributesOfItem(atPath: file.path))?[.modificationDate] as? Date
        }
        var out: [(dir: URL, saved: Date)] = []
        for dir in list(in: sideRoot) {
            if let person = person, People.name(of: dir) != person { continue }
            guard let saved = changed(dir.appendingPathComponent("manifest.json")) else { continue }
            if let result = changed(dir.appendingPathComponent("side.json")), result >= saved, sideResult(dir) != nil { continue }
            out.append((dir: dir, saved: saved))
        }
        return out
    }

    /// The values of the saved result, one per line ("hand_length\tความยาวมือ\t182.1"); those not measured are left out.
    static func values(of dir: URL) -> [(key: String, mm: Double)] {
        guard let text = try? String(contentsOf: dir.appendingPathComponent("result.txt"), encoding: .utf8) else { return [] }
        var out: [(key: String, mm: Double)] = []
        for line in text.split(separator: "\n") {
            let parts = line.split(separator: "\t", omittingEmptySubsequences: false)
            if parts.count >= 3, let mm = Double(parts[2]) { out.append((key: String(parts[0]), mm: mm)) }
        }
        return out
    }

    /// Whose hand, its length and how far off it is, for the list of scans.
    static func summary(of dir: URL) -> String? {
        let person = People.name(of: dir)
        var parts: [String] = person.isEmpty ? [] : [person]
        if let length = values(of: dir).first(where: { $0.key == "hand_length" }) {
            parts.append(String(format: "ความยาวมือ %.1f มม.", length.mm))
            if let real = People.real(person)["hand_length"] { parts.append(String(format: "คลาด %+.1f", length.mm - real)) }
            parts.append("เวอร์ชัน \(version(of: dir) ?? "เก่า")")
        }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    /// The version that worked out the saved result ("version\t8.1", its last line); nil for a result from before 8.1.
    /// Opening a scan works it out again, so this can be newer than the version that took the pictures (manifest "app").
    static func version(of dir: URL) -> String? {
        guard let text = try? String(contentsOf: dir.appendingPathComponent("result.txt"), encoding: .utf8) else { return nil }
        for line in text.split(separator: "\n") where line.hasPrefix("version\t") { return String(line.dropFirst("version\t".count)) }
        return nil
    }

    /// Zip a scan folder (the system makes the archive) so it can be shared.
    static func zip(_ dir: URL) -> URL? {
        var result: URL?
        var error: NSError?
        NSFileCoordinator().coordinate(readingItemAt: dir, options: [.forUploading], error: &error) { zipURL in
            let dest = FileManager.default.temporaryDirectory.appendingPathComponent("scan-" + dir.lastPathComponent + ".zip")
            try? FileManager.default.removeItem(at: dest)
            do { try FileManager.default.copyItem(at: zipURL, to: dest); result = dest } catch { result = nil }
        }
        return result
    }
}

/// What the engine page says about a side recording (summarizeSide in web/side.js), as far as Swift needs it.
struct SideResult: Decodable {
    struct Pose: Decodable {
        let pose: String
        let set: Int
        let take: Int
        let ok: Bool
        let why: String
        let sizes: [String: Double]    // finger → its size 15 mm from the tip, for the fingers this pose gave
        let kept: Kept?                // an earlier take used in place of this one
    }
    struct Kept: Decodable {
        let take: Int
        let ok: Bool
    }
    let app: String            // the version that measured it
    let poses: [Pose]
    let measured: [String]     // fingers with a thickness
}

/// Copies the rows of a single-plane pixel buffer (depth Float32 or confidence UInt8) into tightly packed Data.
func copyPixels(_ pb: CVPixelBuffer, bytesPerPixel: Int) -> (Data, Int, Int) {
    CVPixelBufferLockBaseAddress(pb, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(pb, .readOnly) }
    let w = CVPixelBufferGetWidth(pb), h = CVPixelBufferGetHeight(pb), bpr = CVPixelBufferGetBytesPerRow(pb)
    guard let base = CVPixelBufferGetBaseAddress(pb) else { return (Data(), w, h) }
    var data = Data(capacity: w * h * bytesPerPixel)
    for y in 0..<h {
        let row = base.advanced(by: y * bpr).assumingMemoryBound(to: UInt8.self)
        data.append(row, count: w * bytesPerPixel)
    }
    return (data, w, h)
}

/// Writes captured frames of one scan: JPEG colour image, Float32 depth (metres), UInt8 confidence,
/// camera intrinsics, viewing direction and the 21 hand points, then manifest.json at the end.
final class ScanWriter {
    let dir: URL
    private let queue = DispatchQueue(label: "scan.writer", qos: .userInitiated)
    private let ci = CIContext()
    private var entries: [[String: Any]] = []          // only touched on `queue`
    private var imageW = 0, imageH = 0, depthW = 0, depthH = 0
    private(set) var inFlight = 0                       // only touched on the main thread
    private var count = 0

    init(root: URL = ScanStore.root) throws {
        let fmt = DateFormatter()
        fmt.locale = Locale(identifier: "en_US_POSIX")
        fmt.dateFormat = "yyyy-MM-dd_HH-mm-ss"
        dir = root.appendingPathComponent(fmt.string(from: Date()), isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }

    /// Call on the main thread. Returns false when the frame has no depth. extra: more fields for the frame's entry.
    @discardableResult
    func add(frame: ARFrame, hand: [CGPoint], round: Int, extra: [String: Any] = [:]) -> Bool {
        guard let sd = frame.sceneDepth else { return false }
        let image = frame.capturedImage
        let (depthData, dw, dh) = copyPixels(sd.depthMap, bytesPerPixel: 4)
        let confData = sd.confidenceMap.map { copyPixels($0, bytesPerPixel: 1).0 }
        let k = frame.camera.intrinsics
        let tr = frame.camera.transform
        let K: [Double] = [Double(k.columns.0.x), Double(k.columns.1.y), Double(k.columns.2.x), Double(k.columns.2.y)]
        let look: [Double] = [Double(-tr.columns.2.x), Double(-tr.columns.2.y), Double(-tr.columns.2.z)]
        let lm: [[Double]] = hand.map { [Double($0.x), Double($0.y)] }
        let pose: [Double] = [tr.columns.0, tr.columns.1, tr.columns.2, tr.columns.3].flatMap { [Double($0.x), Double($0.y), Double($0.z), Double($0.w)] }
        let t = frame.timestamp, exposure = frame.camera.exposureDuration * 1000
        let iso = Double(ARWorldTrackingConfiguration.configurableCaptureDeviceForPrimaryCamera?.iso ?? 0)
        let w = CVPixelBufferGetWidth(image), h = CVPixelBufferGetHeight(image)
        let name = String(format: "%03d", count)
        count += 1
        inFlight += 1
        queue.async { [weak self] in
            guard let self = self else { return }
            let ciImage = CIImage(cvPixelBuffer: image)
            let space = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
            let opts: [CIImageRepresentationOption: Any] = [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): 0.92]
            if let jpg = self.ci.jpegRepresentation(of: ciImage, colorSpace: space, options: opts) {
                try? jpg.write(to: self.dir.appendingPathComponent("f\(name).jpg"))
                try? depthData.write(to: self.dir.appendingPathComponent("d\(name).bin"))
                var entry: [String: Any] = ["jpg": "f\(name).jpg", "depth": "d\(name).bin", "K": K, "look": look, "pose": pose, "lm": lm, "t": t,
                                            "round": round,   // which placement of the hand (ScanModel.rounds)
                                            "exposure": exposure, "iso": iso]   // ms: whether the lamps can flicker in it (SteadyLight)
                if let c = confData {
                    try? c.write(to: self.dir.appendingPathComponent("c\(name).bin"))
                    entry["conf"] = "c\(name).bin"
                }
                entry.merge(extra) { _, new in new }
                self.entries.append(entry)
                self.imageW = w; self.imageH = h; self.depthW = dw; self.depthH = dh
            }
            DispatchQueue.main.async { self.inFlight -= 1 }
        }
        return true
    }

    /// Takes frames of a saved scan into this recording, as its flat hands: their files are copied, so the recording can be
    /// measured without the scan.
    func adopt(_ hands: [ScanStore.FlatHand], from scan: URL) {
        queue.async { [weak self] in
            guard let self = self else { return }
            var copied: [String: String] = [:]             // a round can serve both sets
            func copy(_ name: String?) -> String? {
                guard let name = name else { return nil }
                if let done = copied[name] { return done }
                let new = "s" + name
                guard (try? FileManager.default.copyItem(at: scan.appendingPathComponent(name), to: self.dir.appendingPathComponent(new))) != nil else { return nil }
                copied[name] = new
                return new
            }
            for hand in hands {
                guard let jpg = copy(hand.frame["jpg"] as? String), let depth = copy(hand.frame["depth"] as? String) else { continue }
                var entry = hand.frame
                entry.removeValue(forKey: "conf")
                entry["jpg"] = jpg
                entry["depth"] = depth
                entry["pose"] = "flat"                     // in a side recording the pose of the hand, not the camera's
                entry["set"] = hand.set
                entry["take"] = hand.take
                entry["scan"] = scan.lastPathComponent
                self.entries.append(entry)
            }
            guard self.imageW == 0, let data = try? Data(contentsOf: scan.appendingPathComponent("manifest.json")),
                  let manifest = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
            let image = manifest["image"] as? [String: Any], depth = manifest["depth"] as? [String: Any]
            self.imageW = image?["w"] as? Int ?? 0
            self.imageH = image?["h"] as? Int ?? 0
            self.depthW = depth?["w"] as? Int ?? 0
            self.depthH = depth?["h"] as? Int ?? 0
        }
    }

    /// Writes manifest.json with the frames saved so far. Can be called again as more frames come.
    func finish(palmUp: Bool, skipped: [String: Int], extra: [String: Any] = [:], completion: @escaping (URL?) -> Void) {
        queue.async { [weak self] in
            guard let self = self else { return }
            var manifest: [String: Any] = [
                "version": 1,
                "app": AppVersion.now,
                "palmUp": palmUp,
                "device": "iPhone",
                "image": ["w": self.imageW, "h": self.imageH],
                "depth": ["w": self.depthW, "h": self.depthH, "unit": "m"],
                "frames": self.entries,
                "skipped": skipped,
                "steadyLight": SteadyLight.on,
            ]
            manifest.merge(extra) { _, new in new }
            var ok = false
            if !self.entries.isEmpty, let data = try? JSONSerialization.data(withJSONObject: manifest, options: []) {
                ok = (try? data.write(to: self.dir.appendingPathComponent("manifest.json"))) != nil
            }
            let dir = self.dir
            DispatchQueue.main.async { completion(ok ? dir : nil) }
        }
    }

    func discard() {
        let dir = self.dir
        queue.async { try? FileManager.default.removeItem(at: dir) }
    }
}
