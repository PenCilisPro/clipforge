import AVFoundation
import SwiftUI
import UIKit

/// CapCut-style timeline: a fixed playhead in the middle, content that
/// slides under it. Drag to scrub, pinch to zoom. Rows: time ruler, video
/// filmstrip, captions, text overlays, project music.
struct EditorTimeline: View {
    let editor: EditorPlayer
    let videoURL: URL
    /// Source-seconds offset of the clip (0 when playing the rendered clip).
    let clipStart: Double
    let duration: Double
    let cues: [Cue]
    let overlays: [TextOverlay]
    let musicTitle: String?
    let muted: Bool
    let onToggleMute: () -> Void
    let onVideo: () -> Void
    let onCaptions: () -> Void
    let onText: () -> Void
    let onAudio: () -> Void

    @State private var pps: CGFloat = 48          // points per second
    @State private var basePps: CGFloat = 48
    @State private var dragStart: Double?
    @State private var thumbs: [UIImage?] = []

    private let thumbCount = 16
    private let tileWidth: CGFloat = 44
    private let stripHeight: CGFloat = 48
    private let rowHeight: CGFloat = 26

    private var safeDuration: Double { max(0.1, duration) }
    private var contentWidth: CGFloat { CGFloat(safeDuration) * pps }
    private var playhead: Double { min(max(0, editor.clipTime), safeDuration) }

    var body: some View {
        GeometryReader { geo in
            let center: CGFloat = geo.size.width / 2
            let x0: CGFloat = center - CGFloat(playhead) * pps
            ZStack(alignment: .topLeading) {
                Color.clear
                VStack(alignment: .leading, spacing: 8) {
                    ruler.frame(width: contentWidth, height: 18)
                    filmstrip
                    captionRow
                    overlayRow
                    audioRow
                }
                .padding(.top, 6)
                .offset(x: x0)

                playheadLine
                    .frame(height: geo.size.height)
                    .offset(x: center - 1)
            }
            .clipped()
            .contentShape(Rectangle())
            .highPriorityGesture(scrub)
            .simultaneousGesture(zoom)
        }
        .task(id: thumbKey) { await loadThumbnails() }
    }

    // MARK: Gestures

    private var scrub: some Gesture {
        DragGesture(minimumDistance: 4)
            .onChanged { value in
                if dragStart == nil {
                    dragStart = playhead
                    editor.pause()
                }
                let start: Double = dragStart ?? playhead
                let t: Double = start - Double(value.translation.width / pps)
                editor.scrub(to: clipStart + min(max(0, t), safeDuration))
            }
            .onEnded { _ in dragStart = nil }
    }

    private var zoom: some Gesture {
        MagnifyGesture()
            .onChanged { value in
                pps = min(160, max(12, basePps * value.magnification))
            }
            .onEnded { _ in basePps = pps }
    }

    // MARK: Rows

    private var playheadLine: some View {
        VStack(spacing: 0) {
            Rectangle().fill(Color.white).frame(width: 2)
        }
        .shadow(color: .black.opacity(0.6), radius: 2)
        .allowsHitTesting(false)
    }

    /// Ticks with a label every `step` seconds, a dot halfway between.
    private var ruler: some View {
        let step: Double = labelStep
        let pps = self.pps
        let total = safeDuration
        return Canvas { context, size in
            var t: Double = 0
            while t <= total + 0.001 {
                let x = CGFloat(t) * pps
                let label = Text(Self.timecode(t)).font(.system(size: 9, weight: .medium)).foregroundColor(.gray)
                context.draw(label, at: CGPoint(x: x, y: size.height / 2), anchor: .center)
                let half = CGFloat(t + step / 2) * pps
                if t + step / 2 < total {
                    let dot = CGRect(x: half - 1, y: size.height / 2 - 1, width: 2, height: 2)
                    context.fill(Path(ellipseIn: dot), with: .color(.gray.opacity(0.7)))
                }
                t += step
            }
        }
        .allowsHitTesting(false)
    }

    private var labelStep: Double {
        for s in [1.0, 2, 5, 10, 15, 30, 60] where CGFloat(s) * pps >= 56 { return s }
        return 120
    }

    private var filmstrip: some View {
        let count: Int = max(1, Int((contentWidth / tileWidth).rounded(.up)))
        return HStack(spacing: 0) {
            ForEach(0..<count, id: \.self) { i in
                tile(index: i, count: count)
            }
        }
        .frame(width: contentWidth, height: stripHeight, alignment: .leading)
        .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 6, style: .continuous)
                .strokeBorder(Color.white.opacity(0.9), lineWidth: 2)
        )
        .onTapGesture(perform: onVideo)
        .overlay(alignment: .leading) {
            muteButton.offset(x: -64)
        }
    }

    private func tile(index: Int, count: Int) -> some View {
        let w: CGFloat = min(tileWidth, contentWidth - CGFloat(index) * tileWidth)
        let mid: Double = Double((CGFloat(index) + 0.5) * tileWidth / pps)
        let image: UIImage? = thumbnail(at: mid)
        return ZStack {
            Color.surfaceHigh
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
            }
        }
        .frame(width: max(0, w), height: stripHeight)
        .clipped()
    }

    private var muteButton: some View {
        Button(action: onToggleMute) {
            VStack(spacing: 3) {
                Image(systemName: muted ? "speaker.slash.fill" : "speaker.wave.2.fill")
                    .font(.system(size: 15, weight: .semibold))
                Text(muted ? "Unmute" : "Mute")
                    .font(.system(size: 9, weight: .medium))
            }
            .foregroundStyle(muted ? Color.brand : Color.white)
            .frame(width: 52, height: stripHeight)
            .background(Color.surfaceHigh, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(muted ? "Unmute clip audio" : "Mute clip audio")
    }

    private var captionRow: some View {
        ZStack(alignment: .leading) {
            if cues.isEmpty {
                addRow(label: "Auto captions on render", icon: "captions.bubble", action: onCaptions)
            }
            ForEach(cues) { cue in
                block(text: cue.text, icon: nil, start: cue.start, end: cue.end,
                      fill: Color.brand.opacity(0.28), stroke: Color.brand.opacity(0.7), action: onCaptions)
            }
        }
        .frame(width: contentWidth, height: rowHeight, alignment: .leading)
    }

    private var overlayRow: some View {
        ZStack(alignment: .leading) {
            if overlays.isEmpty {
                addRow(label: "Add text", icon: "plus", action: onText)
            }
            ForEach(overlays) { overlay in
                let start: Double = overlay.start ?? 0
                let end: Double = overlay.end ?? safeDuration
                block(text: overlay.text.isEmpty ? "Text" : overlay.text, icon: "textformat",
                      start: start, end: end,
                      fill: Color(red: 1.0, green: 0.62, blue: 0.2).opacity(0.85), stroke: .clear, action: onText)
            }
        }
        .frame(width: contentWidth, height: rowHeight, alignment: .leading)
    }

    private var audioRow: some View {
        ZStack(alignment: .leading) {
            if let musicTitle {
                block(text: musicTitle, icon: "music.note", start: 0, end: safeDuration,
                      fill: Color.surfaceHigh, stroke: Color.white.opacity(0.15), action: onAudio)
            } else {
                addRow(label: "Add audio", icon: "plus", action: onAudio)
            }
        }
        .frame(width: contentWidth, height: rowHeight, alignment: .leading)
    }

    private func block(text: String, icon: String?, start: Double, end: Double,
                       fill: Color, stroke: Color, action: @escaping () -> Void) -> some View {
        let s: Double = min(max(0, start), safeDuration)
        let e: Double = min(max(s, end), safeDuration)
        let width: CGFloat = max(6, CGFloat(e - s) * pps - 2)
        return Button(action: action) {
            HStack(spacing: 4) {
                if let icon { Image(systemName: icon).font(.system(size: 9, weight: .bold)) }
                Text(text).font(.system(size: 10, weight: .semibold)).lineLimit(1)
            }
            .foregroundStyle(.white)
            .padding(.horizontal, 6)
            .frame(width: width, height: rowHeight, alignment: .leading)
            .background(fill, in: RoundedRectangle(cornerRadius: 4, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 4, style: .continuous).strokeBorder(stroke, lineWidth: 1))
            .clipped()
        }
        .buttonStyle(.plain)
        .offset(x: CGFloat(s) * pps)
    }

    private func addRow(label: String, icon: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 6) {
                Image(systemName: icon).font(.system(size: 10, weight: .bold))
                Text(label).font(.system(size: 11, weight: .medium))
                Spacer(minLength: 0)
            }
            .foregroundStyle(Color.white.opacity(0.55))
            .padding(.horizontal, 8)
            .frame(width: contentWidth, height: rowHeight, alignment: .leading)
            .background(Color.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 4, style: .continuous))
        }
        .buttonStyle(.plain)
    }

    // MARK: Thumbnails

    private var thumbKey: String {
        "\(videoURL.absoluteString)|\(Int(clipStart * 10))|\(Int(safeDuration * 10))"
    }

    private func thumbnail(at seconds: Double) -> UIImage? {
        guard !thumbs.isEmpty else { return nil }
        let fraction: Double = seconds / safeDuration
        let index: Int = min(thumbs.count - 1, max(0, Int(fraction * Double(thumbs.count))))
        return thumbs[index]
    }

    /// Frames from the video, evenly spaced over the clip. Filled in one at a
    /// time so the strip appears progressively; kept from the previous window
    /// while a re-trim loads new ones.
    private func loadThumbnails() async {
        try? await Task.sleep(for: .milliseconds(300))
        if Task.isCancelled { return }
        let generator = AVAssetImageGenerator(asset: AVURLAsset(url: videoURL))
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: 160, height: 160)
        let tolerance = CMTime(seconds: 0.5, preferredTimescale: 600)
        generator.requestedTimeToleranceBefore = tolerance
        generator.requestedTimeToleranceAfter = tolerance

        var images: [UIImage?] = thumbs.count == thumbCount ? thumbs : Array(repeating: nil, count: thumbCount)
        for i in 0..<thumbCount {
            if Task.isCancelled { return }
            let t: Double = clipStart + safeDuration * (Double(i) + 0.5) / Double(thumbCount)
            if let result = try? await generator.image(at: CMTime(seconds: t, preferredTimescale: 600)) {
                images[i] = UIImage(cgImage: result.image)
                thumbs = images
            }
        }
    }

    /// "00:03", "01:12"
    static func timecode(_ seconds: Double) -> String {
        let s = Int(max(0, seconds).rounded(.down))
        return String(format: "%02d:%02d", s / 60, s % 60)
    }
}
