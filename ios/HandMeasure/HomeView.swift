import SwiftUI
import ARKit

struct HomeView: View {
    @AppStorage("palmUp") private var palmUp = true
    @State private var showScan = false
    @State private var scans: [URL] = []
    @AppStorage(SteadyLight.key) private var steadyLight = true
    @AppStorage("person") private var person = ""          // whose hand the next scan shows (ScanModel.finish saves it)
    @State private var known: [String] = []
    private let supported = ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth)

    var body: some View {
        NavigationStack {
            List {
                whose
                Section {
                    Picker("วางมือแบบ", selection: $palmUp) {
                        Text("หงายมือ").tag(true)
                        Text("คว่ำมือ").tag(false)
                    }
                    .pickerStyle(.segmented)
                    Button {
                        showScan = true
                    } label: {
                        Label(name.isEmpty ? "ใส่ชื่อเจ้าของมือก่อน" : "สแกนมือของ \(name)", systemImage: "hand.raised.fingers.spread")
                            .font(.headline)
                    }
                    .disabled(!supported || name.isEmpty)
                } footer: {
                    if !supported {
                        Text("เครื่องนี้ไม่มี LiDAR ต้องใช้ iPhone รุ่น Pro (12 Pro ขึ้นไป)")
                    } else {
                        Text(palmUp ? "หงายมือ: วัดความยาวมือจากรอยพับข้อมือ" : "คว่ำมือ: ไม่ได้ความยาวมือ เพราะไม่เห็นรอยพับข้อมือ")
                    }
                }

                Section("วิธีสแกน") {
                    Label("หงายมือขวาบนโต๊ะแข็งเรียบที่สีต่างจากมือ แขนท่อนล่างวางราบแนวเดียวกับมือ ข้อมือตรง นิ้วเหยียดตรง ห่างกันนิดเดียวพอไม่ติดกัน อย่ากางกว้าง", systemImage: "1.circle")
                    Label("ถือมือถือตรงเหนือมือราว 30–35 ซม. ให้เห็นทั้งมือและข้อมือ แล้วกด ถ่ายกรอบมือ", systemImage: "2.circle")
                    Label("กด เริ่มสแกน ถือนิ่ง ๆ จนมือถือสั่นแรง (ครบ 12 ภาพ) แล้วยกมือขึ้นให้พ้นโต๊ะ วางลงใหม่ตรงไหนก็ได้ พอมือนิ่งแอปจะเริ่มรอบถัดไปเอง จนครบ 3 รอบ", systemImage: "3.circle")
                    Label("มือต้องแนบโต๊ะและนิ่งตลอด เปิดไฟให้สว่าง ให้เห็นรอยพับข้อมือชัด", systemImage: "4.circle")
                    Label("ได้ความยาวและความกว้างแล้ว กด ต่อไป เพื่อวัดความอ้วนนิ้ว \(FingerSideModel.poses.count - 1) ท่า เสร็จแล้วแอปจะโชว์มือ 3D", systemImage: "5.circle")
                }
                .font(.subheadline)

                Section("ทดลอง") {
                    Toggle(isOn: $steadyLight) {
                        Label("ลดภาพกระพริบจากหลอดไฟ", systemImage: "lightbulb")
                    }
                    NavigationLink {
                        FrontDepthView()
                    } label: {
                        Label("ความหนานิ้วด้วยกล้องหน้า", systemImage: "faceid")
                    }
                }

                Section("การสแกนที่บันทึกไว้") {
                    NavigationLink {
                        ErrorsView()
                    } label: {
                        Label("สรุปความคลาดเคลื่อน", systemImage: "ruler")
                    }
                    NavigationLink {
                        FingerSideView()
                    } label: {
                        Label("ความอ้วนนิ้วที่ถ่ายไว้", systemImage: "hand.point.up.left")
                    }
                    if scans.isEmpty {
                        Text("ยังไม่มี").foregroundStyle(.secondary)
                    }
                    ForEach(scans, id: \.self) { url in
                        NavigationLink(value: url) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(url.lastPathComponent.replacingOccurrences(of: "_", with: " "))
                                    .font(.body.monospacedDigit())
                                if let s = ScanStore.summary(of: url) {
                                    Text(s).font(.caption).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                    .onDelete { idx in
                        for i in idx { try? FileManager.default.removeItem(at: scans[i]) }
                        People.writeCSV()
                        reload()
                    }
                }
            }
            .navigationTitle("Hand Match")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Text("เวอร์ชัน \(AppVersion.now)").font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationDestination(for: URL.self) { url in
                ResultView(scanURL: url)
            }
            .fullScreenCover(isPresented: $showScan, onDismiss: reload) {
                NavigationStack {
                    ScanView(palmUp: palmUp)
                }
            }
            .onAppear(perform: reload)
        }
    }

    private var name: String { People.clean(person) }

    private var whose: some View {
        Section {
            HStack {
                TextField("ชื่อเล่นหรือรหัส เช่น P01", text: $person)
                    .autocorrectionDisabled()
                    .submitLabel(.done)
                if !known.isEmpty {
                    Menu {
                        ForEach(known, id: \.self) { n in
                            Button(n) { person = n }
                        }
                    } label: {
                        Label("เลือกชื่อเดิม", systemImage: "person.2")
                    }
                }
            }
        } header: {
            Text("มือของใคร")
        } footer: {
            Text("เปลี่ยนชื่อทุกครั้งที่เปลี่ยนคน · ขออนุญาตเจ้าของมือก่อนสแกน ภาพและชื่อเก็บไว้ในเครื่องนี้เท่านั้น")
        }
    }

    private func reload() {
        scans = ScanStore.list()
        known = People.known()
    }
}
