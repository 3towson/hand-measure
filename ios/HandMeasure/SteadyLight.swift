import ARKit
import AVFoundation

/// Keeps lamps from flickering in the camera picture. A lamp on 50 Hz mains gets darker 100 times a second. An exposure of
/// any other length than a whole number of those beats catches more light in one picture than in the next, and since the
/// sensor reads its rows one after the other, bands run through the picture (a classroom with many lamps, 2026-12-26: this app,
/// Apple's camera app and another phone alike). So the exposure is held at one beat, 1/100 s, and only the ISO follows the
/// light. Where that is not enough light, or far too much (daylight, which does not flicker), the camera's own exposure stays.
/// ARKit hands out its camera for this from iOS 16 on, on phones with an ultra-wide camera. Not tried under a flickering lamp yet.
final class SteadyLight {
    static let key = "steadyLight"                         // switch on the home screen, to compare with and without
    static var on: Bool { UserDefaults.standard.object(forKey: key) as? Bool ?? true }

    private static let beat = 0.01                         // seconds
    private static let maxISO: Float = 1600                // above it the picture is too grainy for the wrist crease
    private var last: TimeInterval = 0
    private var before: Float = 0                          // how far off the brightness was when it was last corrected (EV)
    private var worse = 0
    private var given = false                              // up: correcting made it worse, so the camera decides again

    /// Call it with every frame looked at. saving: frames are being kept, so the light is only changed when it is far off.
    func look(at t: TimeInterval, saving: Bool) {
        guard SteadyLight.on, !given, t - last >= 0.4,
              let camera = ARWorldTrackingConfiguration.configurableCaptureDeviceForPrimaryCamera,
              camera.isExposureModeSupported(.custom) else { return }
        last = t
        let held = camera.exposureMode == .custom, seconds = CMTimeGetSeconds(camera.exposureDuration)
        let off = held ? camera.exposureTargetOffset : 0   // positive: brighter than the camera would have it
        guard seconds > 0, seconds.isFinite, off.isFinite else { return }
        if held && abs(off) < (saving ? 0.7 : 0.25) { worse = 0; return }
        if saving && !held { return }
        if held {
            worse = abs(off) > abs(before) + 0.3 && off * before > 0 ? worse + 1 : 0
            before = off
            if worse >= 3 { given = true; release(camera); return }
        }
        let format = camera.activeFormat, needed = camera.iso * Float(seconds / SteadyLight.beat) * powf(2, -off)
        let duration = CMTime(seconds: SteadyLight.beat, preferredTimescale: 1_000_000)
        guard needed >= format.minISO * 0.7, needed <= min(format.maxISO, SteadyLight.maxISO),
              CMTimeCompare(duration, format.minExposureDuration) >= 0, CMTimeCompare(duration, format.maxExposureDuration) <= 0 else {
            if held { release(camera) }
            return
        }
        guard (try? camera.lockForConfiguration()) != nil else { return }
        camera.setExposureModeCustom(duration: duration, iso: min(format.maxISO, max(format.minISO, needed)), completionHandler: nil)
        camera.unlockForConfiguration()
    }

    /// Leaving the camera screen: the camera decides again.
    func stop() {
        given = false
        worse = 0
        before = 0
        if let camera = ARWorldTrackingConfiguration.configurableCaptureDeviceForPrimaryCamera, camera.exposureMode == .custom { release(camera) }
    }

    private func release(_ camera: AVCaptureDevice) {
        guard camera.isExposureModeSupported(.continuousAutoExposure), (try? camera.lockForConfiguration()) != nil else { return }
        camera.exposureMode = .continuousAutoExposure
        camera.unlockForConfiguration()
    }
}
