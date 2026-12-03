import AVFoundation
import SwiftUI
import UIKit

/// CapCut-style timeline: a fixed playhead in the middle, content that
/// slides under it. Drag to scrub, pinch to zoom, tap the clip to select it
/// and drag its orange handles to trim. Rows: time ruler, video filmstrip,
/// captions, text overlays, project music.
///
/// All touches go through ONE drag gesture and ONE tap gesture on the whole
/// timeline, resolved by where the touch lands. There are no nested buttons,
/// so scrubbing across a caption block can never also "tap" it.
struct EditorTimeline: View {
    let editor: EditorPlayer
    let videoURL: URL
    /// Shown in the filmstrip if frames can't be read from the video.
    let fallbackThumbnail: URL?
    /// true when playing the project source (trim is possible).
    let isSource: Bool
    let sourceDuration: Double?
    @Binding var startTime: Double
    @Binding var endTime: Double
    /// Points per second. Owned by the editor so zoom survives opening a tool.
    @Binding var pps: CGFloat
    let cues: [Cue]
    let overlays: [TextOverlay]
    let musicTitle: String?
    let muted: Bool
    let onToggleMute: () -> Void
    /// Tap on the clip when it can't be trimmed here.
    let onVideo: () -> Void
    let onCaptions: () -> Void
    let onText: () -> Void
    let onAudio: () -> Void

    private enum DragMode {
        case scrub(from: Double)
        case trimStart(from: Double)
        case trimEnd(from: Double)
    }

    @State private var drag: DragMode?
    /// Source time the layout is pinned to while a handle is dragged, so the
    /// dragged edge follows the finger while the preview shows the cut frame.
    @State private var anchor: Double?
    @State private var zoomBase: CGFloat?
    @State private var selected = false
    @State private var thumbs: [UIImage?] = []

    // Layout. The tap/drag hit ranges below are derived from these.
    private static let topPad: CGFloat = 6
    private static let rulerHeight: CGFloat = 18
    private static let gap: CGFloat = 8
    private static let stripHeight: CGFloat = 48
    private static let rowHeight: CGFloat = 26
    private static let handleWidth: CGFloat = 16
    private static let tileWidth: CGFloat = 44
    private static let muteWidth: CGFloat = 52
    private static let muteOffset: CGFloat = -76      // from the clip's left edge

    private static let stripY: ClosedRange<CGFloat> = rowRange(0)
    private static let captionY: ClosedRange<CGFloat> = rowRange(1)
    private static let overlayY: ClosedRange<CGFloat> = rowRange(2)
    private static let audioY: ClosedRange<CGFloat> = rowRange(3)

    /// Row 0 is the filmstrip, 1... are the 26pt rows under it.
    private static func rowRange(_ row: Int) -> ClosedRange<CGFloat> {
        let stripTop: CGFloat = topPad + rulerHeight + gap
        if row == 0 { return stripTop...(stripTop + stripHeight) }
        let top: CGFloat = stripTop + stripHeight + gap + CGFloat(row - 1) * (rowHeight + gap)
        return top...(top + rowHeight)
    }

    private static let thumbCount = 16
    /// Coarse-to-fine fill order so the strip looks complete early.
    private static let fillOrder: [Int] = [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15]
    private static let cache = NSCache<NSString, UIImage>()

    private var clipStart: Double { isSource ? startTime : 0 }
    private var duration: Double { max(0.1, endTime - startTime) }
    private var contentWidth: CGFloat { CGFloat(duration) * pps }

    /// Playhead in clip seconds, as laid out.
    private var playhead: Double {
        let source: Double = anchor ?? editor.time
        let t: Double = isSource ? source - startTime : source
        if anchor != nil { return t }   // unclamped so the dragged edge tracks the finger
        return min(max(0, t), duration)
    }

    var body: some View {
        GeometryReader { geo in
            let center: CGFloat = geo.size.width / 2
            let x0: CGFloat = center - CGFloat(playhead) * pps
            ZStack(alignment: .topLeading) {
                Color.clear
                VStack(alignment: .leading, spacing: Self.gap) {
                    ruler.frame(width: contentWidth, height: Self.rulerHeight)
                    filmstrip
                    captionRow
                    overlayRow
                    audioRow
                }
                .padding(.top, Self.topPad)
                .offset(x: x0)

                Rectangle()
                    .fill(Color.white)
                    .frame(width: 2, height: geo.size.height)
                    .shadow(color: .black.opacity(0.6), radius: 2)
                    .offset(x: center - 1)
                    .allowsHitTesting(false)
            }
            .clipped()
            .contentShape(Rectangle())
            .gesture(dragGesture(center: center))
            .simultaneousGesture(zoomGesture)
            .onTapGesture(coordinateSpace: .local) { point in
                tap(at: point, center: center)
            }
        }
        .task(id: thumbKey) { await loadThumbnails() }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Timeline")
        .accessibilityValue(Self.timecode(playhead))
        .accessibilityAdjustableAction { direction in
            let step: Double = direction == .increment ? 1 : -1
            editor.seek(to: clipStart + min(max(0, playhead + step), duration))
        }
    }

    // MARK: Gestures

    private func dragGesture(center: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 4)
            .onChanged { value in dragChanged(value, center: center) }
            .onEnded { _ in dragEnded() }
    }

    private var zoomGesture: some Gesture {
        MagnifyGesture()
            .onChanged { value in
                let base: CGFloat = zoomBase ?? pps
                if zoomBase == nil { zoomBase = base }
                pps = min(160, max(12, base * value.magnification))
            }
            .onEnded { _ in zoomBase = nil }
    }

    private func beginDrag(at point: CGPoint, center: CGFloat) -> DragMode {
        editor.pause()
        if isSource && selected && Self.stripY.contains(point.y) {
            let x0: CGFloat = center - CGFloat(playhead) * pps
            let leftHandle: CGFloat = x0 - Self.handleWidth / 2
            let rightHandle: CGFloat = x0 + contentWidth + Self.handleWidth / 2
            let dLeft: CGFloat = abs(point.x - leftHandle)
            let dRight: CGFloat = abs(point.x - rightHandle)
            if min(dLeft, dRight) <= 24 {
                anchor = editor.time
                UISelectionFeedbackGenerator().selectionChanged()
                return dLeft <= dRight ? .trimStart(from: startTime) : .trimEnd(from: endTime)
            }
        }
        return .scrub(from: playhead)
    }

    private func dragChanged(_ value: DragGesture.Value, center: CGFloat) {
        if zoomBase != nil { return }   // pinching
        let mode: DragMode = drag ?? beginDrag(at: value.startLocation, center: center)
        if drag == nil { drag = mode }
        let dt: Double = Double(value.translation.width / pps)
        switch mode {
        case .scrub(let from):
            let t: Double = min(max(0, from - dt), duration)
            editor.scrub(to: clipStart + t)
        case .trimStart(let from):
            let newStart: Double = min(max(0, from + dt), endTime - 3)
            startTime = newStart
            editor.scrub(to: newStart)
        case .trimEnd(let from):
            let limit: Double = sourceDuration ?? (from + 60)
            let newEnd: Double = max(min(limit, from + dt), startTime + 3)
            endTime = newEnd
            editor.scrub(to: max(startTime, newEnd - 0.1))
        }
    }

    private func dragEnded() {
        if let pinned = anchor {
            anchor = nil
            // Back to where the playhead was, kept inside the new window.
            let upper: Double = max(startTime, endTime - 0.1)
            editor.seek(to: min(max(pinned, startTime), upper))
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
        }
        drag = nil
    }

    private func tap(at point: CGPoint, center: CGFloat) {
        let x0: CGFloat = center - CGFloat(playhead) * pps
        let t: Double = playhead + Double((point.x - center) / pps)
        let inClip: Bool = t >= 0 && t <= duration
        let y: CGFloat = point.y

        if Self.stripY.contains(y) {
            let muteLeft: CGFloat = x0 + Self.muteOffset
            if point.x >= muteLeft && point.x <= muteLeft + Self.muteWidth {
                onToggleMute()
            } else if inClip {
                if isSource { selected.toggle() } else { onVideo() }
            } else {
                selected = false
            }
        } else if Self.captionY.contains(y) {
            guard inClip else { return }
            if let cue = cues.first(where: { t >= $0.start && t < $0.end }) {
                editor.seek(to: clipStart + cue.start)
            }
            onCaptions()
        } else if Self.overlayY.contains(y) {
            if inClip { onText() }
        } else if Self.audioY.contains(y) {
            if inClip { onAudio() }
        } else {
            selected = false
        }
    }

    // MARK: Rows

    /// Labels every `step` seconds, a dot halfway between.
    private var ruler: some View {
        let step: Double = labelStep
        let scale: CGFloat = pps
        let total: Double = duration
        return Canvas { context, size in
            var t: Double = 0
            while t <= total + 0.001 {
                let x: CGFloat = CGFloat(t) * scale
                let label = Text(Self.timecode(t)).font(.system(size: 9, weight: .medium)).foregroundColor(.gray)
                context.draw(label, at: CGPoint(x: x, y: size.height / 2), anchor: .center)
                if t + step / 2 < total {
                    let half: CGFloat = CGFloat(t + step / 2) * scale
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
        let count: Int = max(1, Int((contentWidth / Self.tileWidth).rounded(.up)))
        let showHandles: Bool = selected && isSource
        let border: Color = selected ? Color.brand : Color.clear
        return HStack(spacing: 0) {
            ForEach(0..<count, id: \.self) { i in
                tile(index: i)
            }
        }
        .frame(width: contentWidth, height: Self.stripHeight, alignment: .leading)
        .clipShape(RoundedRectangle(cornerRadius: 4, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 4, style: .continuous).strokeBorder(border, lineWidth: 2))
        .overlay(alignment: .leading) {
            if showHandles { handle("chevron.compact.left").offset(x: -Self.handleWidth) }
        }
        .overlay(alignment: .trailing) {
            if showHandles { handle("chevron.compact.right").offset(x: Self.handleWidth) }
        }
        .overlay(alignment: .topLeading) {
            if selected { durationBadge }
        }
        .overlay(alignment: .leading) {
            muteBadge.offset(x: Self.muteOffset)
        }
        .allowsHitTesting(false)
    }

    private func tile(index: Int) -> some View {
        let w: CGFloat = min(Self.tileWidth, contentWidth - CGFloat(index) * Self.tileWidth)
        let mid: Double = Double((CGFloat(index) + 0.5) * Self.tileWidth / pps)
        let image: UIImage? = thumbnail(at: mid)
        return ZStack {
            Color.surfaceHigh
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
            }
        }
        .frame(width: max(0, w), height: Self.stripHeight)
        .clipped()
    }

    private func handle(_ symbol: String) -> some View {
        Image(systemName: symbol)
            .font(.system(size: 14, weight: .heavy))
            .foregroundStyle(.white)
            .frame(width: Self.handleWidth, height: Self.stripHeight)
            .background(Color.brand, in: RoundedRectangle(cornerRadius: 4, style: .continuous))
    }

    private var durationBadge: some View {
        Text(String(format: "%.1fs", duration))
            .font(.system(size: 10, weight: .bold).monospacedDigit())
            .foregroundStyle(.white)
            .padding(.horizontal, 5)
            .padding(.vertical, 2)
            .background(Color.black.opacity(0.65), in: RoundedRectangle(cornerRadius: 3))
            .padding(4)
    }

    private var muteBadge: some View {
        VStack(spacing: 3) {
            Image(systemName: muted ? "speaker.slash.fill" : "speaker.wave.2.fill")
                .font(.system(size: 15, weight: .semibold))
            Text(muted ? "Unmute" : "Mute")
                .font(.system(size: 9, weight: .medium))
        }
        .foregroundStyle(muted ? Color.brand : Color.white)
        .frame(width: Self.muteWidth, height: Self.stripHeight)
        .background(Color.surfaceHigh, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
    }

    private var captionRow: some View {
        ZStack(alignment: .leading) {
            if cues.isEmpty {
                emptyRow(label: "Auto captions on render", icon: "captions.bubble")
            }
            ForEach(cues) { cue in
                block(text: cue.text, icon: nil, start: cue.start, end: cue.end,
                      fill: Color.brand.opacity(0.28), stroke: Color.brand.opacity(0.7))
            }
        }
        .frame(width: contentWidth, height: Self.rowHeight, alignment: .leading)
        .allowsHitTesting(false)
    }

    private var overlayRow: some View {
        ZStack(alignment: .leading) {
            if overlays.isEmpty {
                emptyRow(label: "Add text", icon: "plus")
            }
            ForEach(overlays) { overlay in
                block(text: overlay.text.isEmpty ? "Text" : overlay.text, icon: "textformat",
                      start: overlay.start ?? 0, end: overlay.end ?? duration,
                      fill: Color(red: 1.0, green: 0.62, blue: 0.2).opacity(0.85), stroke: Color.clear)
            }
        }
        .frame(width: contentWidth, height: Self.rowHeight, alignment: .leading)
        .allowsHitTesting(false)
    }

    private var audioRow: some View {
        ZStack(alignment: .leading) {
            if let musicTitle {
                block(text: musicTitle, icon: "music.note", start: 0, end: duration,
                      fill: Color.surfaceHigh, stroke: Color.white.opacity(0.15))
            } else {
                emptyRow(label: "Add audio", icon: "plus")
            }
        }
        .frame(width: contentWidth, height: Self.rowHeight, alignment: .leading)
        .allowsHitTesting(false)
    }

    private func block(text: String, icon: String?, start: Double, end: Double,
                       fill: Color, stroke: Color) -> some View {
        let s: Double = min(max(0, start), duration)
        let e: Double = min(max(s, end), duration)
        let width: CGFloat = max(6, CGFloat(e - s) * pps - 2)
        return HStack(spacing: 4) {
            if let icon { Image(systemName: icon).font(.system(size: 9, weight: .bold)) }
            Text(text).font(.system(size: 10, weight: .semibold)).lineLimit(1)
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 6)
        .frame(width: width, height: Self.rowHeight, alignment: .leading)
        .background(fill, in: RoundedRectangle(cornerRadius: 4, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 4, style: .continuous).strokeBorder(stroke, lineWidth: 1))
        .clipped()
        .offset(x: CGFloat(s) * pps)
    }

    private func emptyRow(label: String, icon: String) -> some View {
        HStack(spacing: 6) {
            Image(systemName: icon).font(.system(size: 10, weight: .bold))
            Text(label).font(.system(size: 11, weight: .medium))
            Spacer(minLength: 0)
        }
        .foregroundStyle(Color.white.opacity(0.55))
        .padding(.horizontal, 8)
        .frame(width: contentWidth, height: Self.rowHeight, alignment: .leading)
        .background(Color.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 4, style: .continuous))
    }

    // MARK: Thumbnails

    private var thumbKey: String {
        "\(videoURL.path)|\(Int(clipStart * 10))|\(Int(duration * 10))"
    }

    private func cacheKey(_ seconds: Double) -> NSString {
        // Path only: the presigned query string changes on every load.
        "\(videoURL.path)@\(Int((seconds * 10).rounded()))" as NSString
    }

    /// The frame nearest to `seconds`, or the nearest one loaded so far.
    private func thumbnail(at seconds: Double) -> UIImage? {
        guard !thumbs.isEmpty else { return nil }
        let index: Int = min(thumbs.count - 1, max(0, Int(seconds / duration * Double(thumbs.count))))
        if let image = thumbs[index] { return image }
        for d in 1..<max(2, thumbs.count) {
            if index - d >= 0, let image = thumbs[index - d] { return image }
            if index + d < thumbs.count, let image = thumbs[index + d] { return image }
        }
        return nil
    }

    /// Frames evenly spaced over the clip. Cached across editor sessions,
    /// requested as one batch, filled coarse-to-fine. Frames from the old
    /// window stay up while a re-trim loads new ones. If the video can't be
    /// read (no range requests), the clip's rendered thumbnail is used.
    private func loadThumbnails() async {
        let count: Int = Self.thumbCount
        let times: [Double] = (0..<count).map { clipStart + duration * (Double($0) + 0.5) / Double(count) }
        let cached: [UIImage?] = times.map { Self.cache.object(forKey: cacheKey($0)) }
        var frames: [UIImage?] = cached
        if thumbs.count == count {
            for i in frames.indices where frames[i] == nil { frames[i] = thumbs[i] }
        }
        thumbs = frames

        let missing: [Int] = Self.fillOrder.filter { $0 < count && cached[$0] == nil }
        if missing.isEmpty { return }

        try? await Task.sleep(for: .milliseconds(250))   // settle while trimming
        if Task.isCancelled { return }

        let generator = AVAssetImageGenerator(asset: AVURLAsset(url: videoURL))
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: 120, height: 120)
        let tolerance = CMTime(seconds: 0.5, preferredTimescale: 600)
        generator.requestedTimeToleranceBefore = tolerance
        generator.requestedTimeToleranceAfter = tolerance

        let requested: [CMTime] = missing.map { CMTime(seconds: times[$0], preferredTimescale: 600) }
        var loadedAny = false
        for await result in generator.images(for: requested) {
            if Task.isCancelled {
                generator.cancelAllCGImageGeneration()
                return
            }
            guard let cgImage = try? result.image else { continue }
            let seconds: Double = result.requestedTime.seconds
            guard let i = missing.first(where: { abs(times[$0] - seconds) < 0.02 }) else { continue }
            let image = UIImage(cgImage: cgImage)
            Self.cache.setObject(image, forKey: cacheKey(times[i]))
            frames[i] = image
            thumbs = frames
            loadedAny = true
        }

        if !loadedAny && !cached.contains(where: { $0 != nil }) {
            await loadFallback()
        }
    }

    private func loadFallback() async {
        guard let url = fallbackThumbnail,
              let result = try? await URLSession.shared.data(from: url),
              let image = UIImage(data: result.0) else { return }
        if Task.isCancelled { return }
        thumbs = Array(repeating: image, count: Self.thumbCount)
    }

    /// "00:03", "01:12"
    static func timecode(_ seconds: Double) -> String {
        let s = Int(max(0, seconds).rounded(.down))
        return String(format: "%02d:%02d", s / 60, s % 60)
    }
}
