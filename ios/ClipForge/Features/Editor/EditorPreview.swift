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
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .contentShape(Rectangle())
        .onTapGesture { editor.toggle() }
        .overlay {
            if !editor.isPlaying {
                Image(systemName: "play.fill")
                    .font(.title)
                    .foregroundStyle(.white)
                    .frame(width: 56, height: 56)
                    .background(.black.opacity(0.4), in: Circle())
                    .allowsHitTesting(false)
            }
        }
    }

    private func video(size: CGSize) -> some View {
        PlayerLayerView(player: editor.player, gravity: clip.videoFit == "contain" ? .resizeAspect : .resizeAspectFill)
            .scaleEffect(clip.videoScale / 100)
            .scaleEffect(x: clip.videoFlip == "h" ? -1 : 1, y: clip.videoFlip == "v" ? -1 : 1)
            .rotationEffect(.degrees(clip.videoRotate))
            .offset(x: size.width * clip.videoX / 100, y: size.height * clip.videoY / 100)
            .brightness(clip.videoBrightness / 200)
            .contrast(1 + clip.videoContrast / 100)
            .saturation(1 + clip.videoSaturation / 100)
    }

    // MARK: Captions

    private var activeCue: Cue? {
        let t = editor.clipTime
        return cues.first { t >= $0.start && t < $0.end }
    }

    @ViewBuilder private func captionLayer(size: CGSize) -> some View {
        if let cue = activeCue {
            let fontSize = (clip.captionSize > 0 ? clip.captionSize : 60) * size.width / 1080
            Text(captionText(cue.text))
                .font(.system(size: max(10, fontSize), weight: .black))
                .kerning(fontSize * clip.captionLetterSpacing / 100)
                .foregroundStyle(Color(hex: clip.captionColor))
                .multilineTextAlignment(.center)
                .shadow(color: clip.captionStroke ? Color(hex: clip.captionStrokeColor) : .clear,
                        radius: clip.captionStroke ? clip.captionStrokeSize * 0.5 : 0)
                .shadow(color: clip.captionShadow ? Color(hex: clip.captionShadowColor).opacity(0.8) : .clear,
                        radius: clip.captionShadow ? clip.captionShadowSize : 0, y: clip.captionShadow ? 2 : 0)
                .frame(width: size.width * clip.captionWidth / 100)
                .position(captionPoint(size: size))
                .allowsHitTesting(false)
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
            return CGPoint(x: size.width * x / 100, y: size.height * y / 100)
        }
        let y: Double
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
        Text(overlay.text)
            .font(.system(size: max(8, overlay.size * size.width / 1080), weight: overlay.bold ? .heavy : .regular))
            .foregroundStyle(Color(hex: overlay.color))
            .multilineTextAlignment(.center)
            .padding(.horizontal, overlay.bg ? 8 : 0)
            .background(overlay.bg ? Color.black.opacity(0.6) : .clear, in: RoundedRectangle(cornerRadius: 6))
            .frame(width: size.width * overlay.width / 100)
            .position(x: size.width * overlay.x / 100, y: size.height * overlay.y / 100)
            .allowsHitTesting(false)
    }
}
