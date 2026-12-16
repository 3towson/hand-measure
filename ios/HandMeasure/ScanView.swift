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

/// Where to put the hand before a scan, like the face outline of a face scan: a right hand with the fingers toward the
/// top of the screen (thumb on the right when palm-up, on the left when palm-down), the wrist and a short stretch of
/// forearm below, sized for a phone held 30–35 cm above an average hand. Outside the outline is dimmed. Dashed white
/// until the hand is ready, then solid green. Hand sizes differ, so the hand only has to sit inside it, not fill it.
struct HandGuide: View {
    let palmUp: Bool
    let ready: Bool

    /// Fingers as (base x, base y, angle in degrees toward the thumb side, length, width), in hand lengths, with the
    /// wrist crease centre at (0, 0) and y growing down the screen; palm-up right hand (thumb at +x).
    static let fingers: [(CGFloat, CGFloat, CGFloat, CGFloat, CGFloat)] = [
        (0.155, -0.54, 7, 0.38, 0.095),     // index
        (0.050, -0.57, 1, 0.43, 0.100),     // middle: tip one hand length above the crease
        (-0.055, -0.555, -5, 0.40, 0.095),  // ring
        (-0.160, -0.51, -12, 0.32, 0.085),  // little
        (0.170, -0.20, 50, 0.36, 0.110),    // thumb
    ]

    static func outline(in size: CGSize, mirrored: Bool) -> CGPath {
        // the outline spans x -0.27 ... 0.50 hand lengths; fit it to the screen and keep the fingertips below the HUD
        let L = min(size.height * 0.43, size.width * 0.92 / 0.77)
        let s: CGFloat = mirrored ? -1 : 1
        let base = CGAffineTransform(translationX: size.width / 2 - s * 0.115 * L, y: size.height * 0.21 + L)
            .scaledBy(x: s * L, y: L)
        var t = base
        var shape = CGPath(roundedRect: CGRect(x: -0.225, y: -0.58, width: 0.45, height: 0.56),
                           cornerWidth: 0.1, cornerHeight: 0.1, transform: &t)                  // palm
        t = base
        shape = shape.union(CGPath(roundedRect: CGRect(x: -0.165, y: -0.12, width: 0.33, height: 0.47),
                                   cornerWidth: 0.04, cornerHeight: 0.04, transform: &t))        // wrist and forearm
        for (x, y, deg, len, w) in fingers {
            var ft = CGAffineTransform(rotationAngle: deg * .pi / 180)
                .concatenating(CGAffineTransform(translationX: x, y: y))
                .concatenating(base)
            let finger = CGPath(roundedRect: CGRect(x: -w / 2, y: -len, width: w, height: len + 0.08),
                                cornerWidth: w * 0.49, cornerHeight: w * 0.49, transform: &ft)
            shape = shape.union(finger)
        }
        return shape
    }

    var body: some View {
        Canvas { ctx, size in
            let hand = Path(HandGuide.outline(in: size, mirrored: !palmUp))
            var dim = Path(CGRect(origin: .zero, size: size))
            dim.addPath(hand)
            ctx.fill(dim, with: .color(.black.opacity(0.35)), style: FillStyle(eoFill: true))
            ctx.stroke(hand, with: .color(ready ? .green : .white),
                       style: StrokeStyle(lineWidth: 4, lineCap: .round, lineJoin: .round, dash: ready ? [] : [12, 9]))
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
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
            HandGuide(palmUp: model.palmUp, ready: model.handReady)
                .ignoresSafeArea()
                .opacity(model.scanning ? 0 : 1)          // the hand moves on screen while tilting: no outline then
                .animation(.easeInOut(duration: 0.4), value: model.scanning)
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
