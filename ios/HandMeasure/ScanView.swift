import SwiftUI
import ARKit
import SceneKit

/// Camera feed of the shared ARSession.
struct ARCameraView: UIViewRepresentable {
    let session: ARSession
    func makeUIView(context: Context) -> ARSCNView {
        let v = ARSCNView(frame: .zero)
        v.session = session
        v.scene = SCNScene()
        v.automaticallyUpdatesLighting = false
        v.rendersCameraGrain = false
        return v
    }
    func updateUIView(_ uiView: ARSCNView, context: Context) {}
}

/// Hand skeleton drawn over the camera.
struct HandOverlay: View {
    let points: [CGPoint]
    static let chains: [[Int]] = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [0, 9, 10, 11, 12], [0, 13, 14, 15, 16], [0, 17, 18, 19, 20], [5, 9, 13, 17]]
    var body: some View {
        Canvas { ctx, _ in
            guard points.count == 21 else { return }
            for chain in HandOverlay.chains {
                var path = Path()
                path.move(to: points[chain[0]])
                for i in chain.dropFirst() { path.addLine(to: points[i]) }
                ctx.stroke(path, with: .color(.green), lineWidth: 3)
            }
            for p in points {
                ctx.fill(Path(ellipseIn: CGRect(x: p.x - 4, y: p.y - 4, width: 8, height: 8)), with: .color(.red))
            }
        }
        .allowsHitTesting(false)
    }
}

struct ScanView: View {
    @StateObject private var model: ScanModel
    @Environment(\.dismiss) private var dismiss

    init(palmUp: Bool) {
        _model = StateObject(wrappedValue: ScanModel(palmUp: palmUp))
    }

    var body: some View {
        ZStack {
            ARCameraView(session: model.session)
                .ignoresSafeArea()
                .background(GeometryReader { geo in
                    Color.clear
                        .onAppear { model.viewportSize = geo.size }
                        .onChange(of: geo.size) { _, s in model.viewportSize = s }
                })
            HandOverlay(points: model.points).ignoresSafeArea()
            VStack(spacing: 10) {
                hud
                Spacer()
                controls
            }
            .padding()
        }
        .navigationBarBackButtonHidden(true)
        .toolbar(.hidden, for: .navigationBar)
        .onAppear { model.run() }
        .onDisappear { model.pause() }
        .navigationDestination(item: $model.finishedURL) { url in
            ResultView(scanURL: url)
        }
    }

    private var hud: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(model.message)
                .font(.headline)
                .foregroundStyle(.white)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 6) {
                Text(String(format: "เอียง %.0f°", model.tilt))
                Text("·")
                Text("เก็บแล้ว \(model.saved) เฟรม")
                Text("·")
                Text(model.palmUp ? "หงายมือ" : "คว่ำมือ")
            }
            .font(.subheadline.monospacedDigit())
            .foregroundStyle(.white.opacity(0.85))
            if model.scanning {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 104), spacing: 6)], spacing: 6) {
                    ForEach(Zone.allCases) { z in
                        let n = model.counts[z] ?? 0
                        let done = n >= z.need
                        Text("\(z.title) \(min(n, z.need))/\(z.need)")
                            .font(.caption.weight(.semibold))
                            .padding(.vertical, 6).padding(.horizontal, 8)
                            .frame(maxWidth: .infinity)
                            .background(done ? Color.green.opacity(0.85) : (model.zone == z ? Color.yellow.opacity(0.9) : Color.white.opacity(0.25)))
                            .foregroundStyle(done || model.zone == z ? Color.black : Color.white)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                    }
                }
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.black.opacity(0.55))
        .clipShape(RoundedRectangle(cornerRadius: 14))
    }

    private var controls: some View {
        HStack(spacing: 12) {
            Button {
                if model.scanning { model.cancel() }
                dismiss()
            } label: {
                Label("ปิด", systemImage: "xmark")
            }
            .buttonStyle(.bordered)
            .tint(.white)

            Button {
                model.setTorch(!model.torchOn)
            } label: {
                Image(systemName: model.torchOn ? "flashlight.on.fill" : "flashlight.off.fill")
            }
            .buttonStyle(.bordered)
            .tint(.white)
            .accessibilityLabel(model.torchOn ? "ปิดไฟฉาย" : "เปิดไฟฉาย")

            if model.scanning {
                Button {
                    model.finish()
                } label: {
                    Text("เสร็จ (\(model.saved))").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .disabled(model.saved < 8)
            } else {
                Button {
                    model.start()
                } label: {
                    Text("เริ่มสแกน").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .disabled(!model.handReady || !model.supported)
            }
        }
        .controlSize(.large)
    }
}
