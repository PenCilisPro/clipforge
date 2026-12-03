import AVFoundation
import Observation
import SwiftUI

/// Drives the editor preview. With the project's source video it loops the
/// trim window and reports the playhead in source seconds. Split uploads
/// can't be played from source, so the rendered clip is the fallback.
@Observable
@MainActor
final class EditorPlayer {
    let player = AVPlayer()
    private(set) var time: Double = 0
    private(set) var isPlaying = false
    /// true when playing the project source (timeline = source seconds).
    private(set) var isSource = false
    var window: ClosedRange<Double> = 0...1

    @ObservationIgnored private var observer: Any?

    func load(url: URL, isSource: Bool, window: ClosedRange<Double>) {
        self.isSource = isSource
        self.window = window
        player.replaceCurrentItem(with: AVPlayerItem(url: url))
        if let observer { player.removeTimeObserver(observer) }
        observer = player.addPeriodicTimeObserver(
            forInterval: CMTime(seconds: 0.05, preferredTimescale: 600), queue: .main
        ) { [weak self] t in
            MainActor.assumeIsolated { self?.tick(t.seconds) }
        }
        seek(to: isSource ? window.lowerBound : 0)
    }

    private func tick(_ seconds: Double) {
        guard seconds.isFinite else { return }
        time = seconds
        isPlaying = player.timeControlStatus == .playing
        let end = isSource ? window.upperBound : (player.currentItem?.duration.seconds ?? .infinity)
        if seconds >= end - 0.03 {
            seek(to: isSource ? window.lowerBound : 0)
        }
    }

    /// Playhead relative to the clip start (what captions and overlays use).
    var clipTime: Double { isSource ? time - window.lowerBound : time }

    func seek(to seconds: Double) {
        player.seek(to: CMTime(seconds: seconds, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
        time = seconds
    }

    func toggle() {
        if player.timeControlStatus == .playing { player.pause() } else { player.play() }
        isPlaying = player.timeControlStatus == .playing || player.rate > 0
    }

    func pause() {
        player.pause()
        isPlaying = false
    }

    /// Fast, slightly imprecise seek for timeline dragging.
    func scrub(to seconds: Double) {
        let tolerance = CMTime(seconds: 0.05, preferredTimescale: 600)
        player.seek(to: CMTime(seconds: seconds, preferredTimescale: 600),
                    toleranceBefore: tolerance, toleranceAfter: tolerance)
        time = seconds
    }

    func stop() {
        player.pause()
        if let observer { player.removeTimeObserver(observer) }
        observer = nil
    }
}

/// The output canvas: video placed per the Frame settings, captions and text
/// overlays on top. Fonts are approximated with system fonts; the server
/// renders the real ones.
struct EditorCanvas: View {
    let clip: Clip
    let cues: [Cue]
    let editor: EditorPlayer

    private var aspect: CGFloat {
        switch clip.outputAspect {
        case "16:9": return 16 / 9
        case "1:1": return 1
        default: return 9 / 16
        }
    }

    var body: some View {
        GeometryReader { geo in
            let size = geo.size
            ZStack {
                Color.black
                if clip.videoFit == "contain" && clip.videoBackgroundBlur {
                    PlayerLayerView(player: editor.player, gravity: .resizeAspectFill)
                        .blur(radius: 24)
                        .opacity(0.7)
                }
                video(size: size)
                if editor.isSource { captionLayer(size: size) }
                ForEach(clip.textOverlays) { overlay in
                    if overlayVisible(overlay) { overlayText(overlay, size: size) }
                }
            }
            .clipped()
        }
        .aspectRatio(aspect, contentMode: .fit)
        .contentShape(Rectangle())
        .onTapGesture { editor.toggle() }
    }

    // Values are computed up front with explicit CGFloat/Color types: long
    // modifier chains that mix Double, CGFloat and inline ternaries make
    // Swift's type checker give up ("unable to type-check ... in reasonable time").

    private func video(size: CGSize) -> some View {
        let gravity: AVLayerVideoGravity = clip.videoFit == "contain" ? .resizeAspect : .resizeAspectFill
        let scale = CGFloat(clip.videoScale / 100)
        let flipX: CGFloat = clip.videoFlip == "h" ? -1 : 1
        let flipY: CGFloat = clip.videoFlip == "v" ? -1 : 1
        let dx: CGFloat = size.width * CGFloat(clip.videoX / 100)
        let dy: CGFloat = size.height * CGFloat(clip.videoY / 100)
        let brightness: Double = clip.videoBrightness / 200
        let contrast: Double = 1 + clip.videoContrast / 100
        let saturation: Double = 1 + clip.videoSaturation / 100
        return PlayerLayerView(player: editor.player, gravity: gravity)
            .scaleEffect(scale)
            .scaleEffect(x: flipX, y: flipY)
            .rotationEffect(.degrees(clip.videoRotate))
            .offset(x: dx, y: dy)
            .brightness(brightness)
            .contrast(contrast)
            .saturation(saturation)
    }

    // MARK: Captions

    private var activeCue: Cue? {
        let t = editor.clipTime
        return cues.first { t >= $0.start && t < $0.end }
    }

    @ViewBuilder private func captionLayer(size: CGSize) -> some View {
        if let cue = activeCue {
            CaptionText(
                text: captionText(cue.text),
                style: CaptionLook(clip: clip, canvasWidth: size.width),
                point: captionPoint(size: size)
            )
        }
    }

    /// "Words per screen": show only the slice of the cue under the playhead.
    private func captionText(_ text: String) -> String {
        let words = text.split(whereSeparator: \.isWhitespace)
        let per = Int(clip.captionWords)
        guard per > 0, words.count > per, let cue = activeCue else { return text }
        let progress = (editor.clipTime - cue.start) / max(0.01, cue.end - cue.start)
        let chunks = stride(from: 0, to: words.count, by: per).map { words[$0..<min($0 + per, words.count)] }
        let index = min(chunks.count - 1, max(0, Int(progress * Double(chunks.count))))
        return chunks[index].joined(separator: " ")
    }

    private func captionPoint(size: CGSize) -> CGPoint {
        if let x = clip.captionX, let y = clip.captionY {
            return CGPoint(x: size.width * CGFloat(x / 100), y: size.height * CGFloat(y / 100))
        }
        let y: CGFloat
        switch clip.captionPosition {
        case "top": y = 0.2
        case "middle": y = 0.5
        default: y = 0.75
        }
        return CGPoint(x: size.width / 2, y: size.height * y)
    }

    // MARK: Text overlays

    private func overlayVisible(_ overlay: TextOverlay) -> Bool {
        guard let start = overlay.start, let end = overlay.end else { return true }
        let t = editor.clipTime
        return t >= start && t < end
    }

    private func overlayText(_ overlay: TextOverlay, size: CGSize) -> some View {
        let fontSize: CGFloat = max(8, CGFloat(overlay.size) * size.width / 1080)
        let weight: Font.Weight = overlay.bold ? .heavy : .regular
        let padding: CGFloat = overlay.bg ? 8 : 0
        let boxColor: Color = overlay.bg ? Color.black.opacity(0.6) : Color.clear
        let width: CGFloat = size.width * CGFloat(overlay.width / 100)
        let point = CGPoint(x: size.width * CGFloat(overlay.x / 100), y: size.height * CGFloat(overlay.y / 100))
        return Text(overlay.text)
            .font(.system(size: fontSize, weight: weight))
            .foregroundStyle(Color(hex: overlay.color))
            .multilineTextAlignment(.center)
            .padding(.horizontal, padding)
            .background(boxColor, in: RoundedRectangle(cornerRadius: 6))
            .frame(width: width)
            .position(point)
            .allowsHitTesting(false)
    }
}

/// Caption appearance, resolved to concrete values once.
private struct CaptionLook {
    let fontSize: CGFloat
    let kerning: CGFloat
    let color: Color
    let strokeColor: Color
    let strokeRadius: CGFloat
    let shadowColor: Color
    let shadowRadius: CGFloat
    let shadowY: CGFloat
    let width: CGFloat

    init(clip: Clip, canvasWidth: CGFloat) {
        let base: CGFloat = clip.captionSize > 0 ? CGFloat(clip.captionSize) : 60
        let size: CGFloat = base * canvasWidth / 1080
        fontSize = max(10, size)
        kerning = size * CGFloat(clip.captionLetterSpacing / 100)
        color = Color(hex: clip.captionColor)
        if clip.captionStroke {
            strokeColor = Color(hex: clip.captionStrokeColor)
            strokeRadius = CGFloat(clip.captionStrokeSize) * 0.5
        } else {
            strokeColor = .clear
            strokeRadius = 0
        }
        if clip.captionShadow {
            shadowColor = Color(hex: clip.captionShadowColor).opacity(0.8)
            shadowRadius = CGFloat(clip.captionShadowSize)
            shadowY = 2
        } else {
            shadowColor = .clear
            shadowRadius = 0
            shadowY = 0
        }
        width = canvasWidth * CGFloat(clip.captionWidth / 100)
    }
}

private struct CaptionText: View {
    let text: String
    let style: CaptionLook
    let point: CGPoint

    var body: some View {
        Text(text)
            .font(.system(size: style.fontSize, weight: .black))
            .kerning(style.kerning)
            .foregroundStyle(style.color)
            .multilineTextAlignment(.center)
            .shadow(color: style.strokeColor, radius: style.strokeRadius)
            .shadow(color: style.shadowColor, radius: style.shadowRadius, x: 0, y: style.shadowY)
            .frame(width: style.width)
            .position(point)
            .allowsHitTesting(false)
    }
}
