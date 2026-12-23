import Foundation

/// Whose hand each scan shows and that hand's real sizes (tape or caliper), to find out how far off the app is.
/// The name is in person.txt in the scan's folder, so an old scan can be named later. The real sizes belong to the
/// person (Documents/people.json): typed in once, they count for every scan of that hand. Every change rewrites
/// Documents/hand-errors.csv. Nothing leaves the phone unless the user shares it.
enum People {
    /// One measured value of one scan next to the real one (mm).
    struct Row {
        let person: String
        let scan: String
        let key: String
        let app: Double
        let real: Double
        let version: String             // of the app that worked the value out; "เก่า" = before 8.1
        var error: Double { app - real }
    }

    private static var docs: URL { FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0] }
    private static var file: URL { docs.appendingPathComponent("people.json") }
    static var csv: URL { docs.appendingPathComponent("hand-errors.csv") }

    /// A name as it is stored: single spaces, no line breaks, at most 40 characters.
    static func clean(_ name: String) -> String {
        let words = name.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }
        return String(words.joined(separator: " ").prefix(40))
    }

    static func name(of scan: URL) -> String {
        let text = try? String(contentsOf: scan.appendingPathComponent("person.txt"), encoding: .utf8)
        return clean(text ?? "")
    }

    static func setName(_ name: String, of scan: URL) {
        try? clean(name).write(to: scan.appendingPathComponent("person.txt"), atomically: true, encoding: .utf8)
        writeCSV()
    }

    /// Every name used so far, for picking one again.
    static func known() -> [String] {
        var names = Set(load().keys)
        for scan in ScanStore.list() { names.insert(name(of: scan)) }
        names.remove("")
        return names.sorted()
    }

    static func real(_ name: String) -> [String: Double] { load()[name] ?? [:] }

    static func setReal(_ values: [String: Double], for name: String) {
        guard !name.isEmpty else { return }
        var all = load()
        all[name] = values
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        if let data = try? encoder.encode(all) { try? data.write(to: file, options: .atomic) }
        writeCSV()
    }

    private static func load() -> [String: [String: Double]] {
        guard let data = try? Data(contentsOf: file) else { return [:] }
        return (try? JSONDecoder().decode([String: [String: Double]].self, from: data)) ?? [:]
    }

    /// Every value of every scan that has both sizes, newest scan first.
    static func rows() -> [Row] {
        let all = load()
        var out: [Row] = []
        for scan in ScanStore.list() {
            let person = name(of: scan)
            guard let real = all[person], !person.isEmpty else { continue }
            let version = ScanStore.version(of: scan) ?? "เก่า"
            for value in ScanStore.values(of: scan) {
                if let mm = real[value.key], mm > 0 {
                    out.append(Row(person: person, scan: scan.lastPathComponent, key: value.key, app: value.mm, real: mm, version: version))
                }
            }
        }
        return out
    }

    static func label(_ key: String) -> String {
        let whole = ["hand_length": "ความยาวมือ", "hand_width": "ความกว้างมือ", "palm_thickness": "ความหนาฝ่ามือ"]
        if let text = whole[key] { return text }
        let fingers = ["thumb": "นิ้วโป้ง", "index": "นิ้วชี้", "middle": "นิ้วกลาง", "ring": "นิ้วนาง", "little": "นิ้วก้อย"]
        let kinds = ["length": "ความยาว", "width": "ความกว้างท่อนโคน", "width2": "ความกว้างท่อนกลาง", "thickness": "ความหนาท่อนโคน", "thickness2": "ความหนาท่อนกลาง", "circ": "เส้นรอบ"]
        let parts = key.split(separator: "_").map { String($0) }
        guard parts.count == 2, let finger = fingers[parts[0]], let kind = kinds[parts[1]] else { return key }
        return finger + " " + kind
    }

    /// One line per value, with a byte order mark so that Excel reads the Thai text.
    static func writeCSV() {
        func quoted(_ s: String) -> String { "\"" + s.replacingOccurrences(of: "\"", with: "\"\"") + "\"" }
        var lines = ["ชื่อ,สแกน,ค่าที่วัด,แอป (มม.),วัดจริง (มม.),คลาด (มม.),คลาด (%),เวอร์ชัน"]
        for r in rows() {
            let cells: [String] = [
                quoted(r.person),
                quoted(r.scan.replacingOccurrences(of: "_", with: " ")),
                quoted(label(r.key)),
                String(format: "%.1f", r.app),
                String(format: "%.1f", r.real),
                String(format: "%.1f", r.error),
                String(format: "%.1f", r.error / r.real * 100),
                quoted(r.version),
            ]
            lines.append(cells.joined(separator: ","))
        }
        let text = "\u{FEFF}" + lines.joined(separator: "\r\n") + "\r\n"
        try? text.write(to: csv, atomically: true, encoding: .utf8)
    }
}
