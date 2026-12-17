import SwiftUI
import ARKit
import SceneKit

/// The camera view itself reports its size: hand points are mapped into exactly the area the camera image fills,
/// edge to edge like the overlays. (Measured with a GeometryReader in a background before, which most likely left out
/// the safe areas: the outline came out smaller than the hand on screen.)
final class CameraSCNView: ARSCNView {
    var onSize: ((CGSize) -> Void)?
    override func layoutSubviews() {
        super.layoutSubviews()
        onSize?(bounds.size)
    }
}

/// Camera feed of the shared ARSession.
struct ARCameraView: UIViewRepresentable {
    let session: ARSession
    let onSize: (CGSize) -> Void
    func makeUIView(context: Context) -> CameraSCNView {
        let v = CameraSCNView(frame: .zero)
        v.session = session
        v.scene = SCNScene()
        v.automaticallyUpdatesLighting = false
        v.rendersCameraGrain = false
        v.onSize = onSize
        return v
    }
    func updateUIView(_ uiView: CameraSCNView, context: Context) { uiView.onSize = onSize }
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

/// The outline to keep the hand in, made from the user's own hand when "ถ่ายกรอบมือ" was pressed with the phone
/// straight above it: the hand's real edge as Vision cut it out (ScanModel.handEdge), or, when that failed, a shape
/// drawn from the 21 tracked points. It stays on screen through the scan, so the phone stays about as far from the
/// hand as then (the hand shrinks or grows inside it otherwise). Outside is dimmed before the scan. Dashed white while
/// the hand is off the outline, solid green when it fits.
struct HandGuide: View {
    let points: [CGPoint]?
    let edge: [CGPoint]?
    let fits: Bool
    let dim: Bool

    static func shape(_ p: [CGPoint], _ edge: [CGPoint]?) -> CGPath {
        guard let e = edge, e.count >= 3 else { return fromPoints(p) }
        let path = CGMutablePath()
        path.addLines(between: e)
        path.closeSubpath()
        return path
    }

    /// Fingers and thumb as capsules along their points, the palm a rounded shape through the wrist and knuckles, plus
    /// the stretch of wrist that has to be in view; widths from the knuckle span (finger ≈ span / 3.3, as in measure.js).
    static func fromPoints(_ p: [CGPoint]) -> CGPath {
        let span = hypot(p[5].x - p[17].x, p[5].y - p[17].y), fw = span / 3.3
        func stroked(_ pts: [CGPoint], _ width: CGFloat, _ cap: CGLineCap = .round) -> CGPath {
            let line = CGMutablePath()
            line.addLines(between: pts)
            return line.copy(strokingWithWidth: width, lineCap: cap, lineJoin: .round, miterLimit: 10)
        }
        let palm = CGMutablePath()
        palm.addLines(between: [0, 1, 5, 9, 13, 17].map { p[$0] })
        palm.closeSubpath()
        var shape = palm.union(palm.copy(strokingWithWidth: fw, lineCap: .round, lineJoin: .round, miterLimit: 10))
        // the wrist crease can lie 2-3 cm past the tracker's wrist point: show the wrist that far (as ScanModel checks)
        let w = p[0], k = p[9]
        shape = shape.union(stroked([w, CGPoint(x: w.x + (w.x - k.x) * 0.45, y: w.y + (w.y - k.y) * 0.45)], span * 0.9, .butt))
        for ids in [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]] {
            shape = shape.union(stroked(ids.map { p[$0] }, fw))
        }
        return shape.union(stroked([1, 2, 3, 4].map { p[$0] }, fw * 1.15))
    }

    var body: some View {
        Canvas { ctx, size in
            guard let p = points, p.count == 21 else { return }
            let hand = Path(HandGuide.shape(p, edge))
            if dim {
                var shade = Path(CGRect(origin: .zero, size: size))
                shade.addPath(hand)
                ctx.fill(shade, with: .color(.black.opacity(0.35)), style: FillStyle(eoFill: true))
            }
            ctx.stroke(hand, with: .color(fits ? .green : .white),
                       style: StrokeStyle(lineWidth: 4, lineCap: .round, lineJoin: .round, dash: fits ? [] : [12, 9]))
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
            ARCameraView(session: model.session) { size in model.viewportSize = size }
                .ignoresSafeArea()
            HandGuide(points: model.template, edge: model.templateEdge, fits: model.handFits, dim: !model.scanning)
                .ignoresSafeArea()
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
            } else if model.template == nil {
                Button {
                    model.captureTemplate()
                } label: {
                    Label("ถ่ายกรอบมือ", systemImage: "camera.viewfinder").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .disabled(!model.canCapture || model.makingTemplate || !model.supported)
            } else {
                Button {
                    model.clearTemplate()
                } label: {
                    Text("ถ่ายใหม่")
                }
                .buttonStyle(.bordered)
                .tint(.white)

                Button {
                    model.start()
                } label: {
                    Text("เริ่มสแกน").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .disabled(!model.handReady || !model.handFits || !model.supported)
            }
        }
        .controlSize(.large)
    }
}
