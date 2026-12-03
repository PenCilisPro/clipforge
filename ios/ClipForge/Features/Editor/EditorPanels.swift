import AVFoundation
import SwiftUI

// MARK: - Shared controls

struct PanelSection<Content: View>: View {
    let title: String
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title.uppercased())
                .font(.system(size: 11, weight: .semibold))
                .kerning(0.6)
                .foregroundStyle(.secondary)
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Color.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}

struct SliderRow: View {
    let label: String
    @Binding var value: Double
    let range: ClosedRange<Double>
    var step: Double = 1
    var format: (Double) -> String = { String(Int($0.rounded())) }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(label)
                Spacer()
                Text(format(value)).monospacedDigit().foregroundStyle(.secondary)
            }
            .font(.subheadline)
            Slider(value: $value, in: range, step: step)
        }
    }
}

/// Binding<Color> over a "#RRGGBB" string field.
func hexColor(_ binding: Binding<String>) -> Binding<Color> {
    Binding(
        get: { Color(hex: binding.wrappedValue) },
        set: { binding.wrappedValue = $0.hexString }
    )
}

// MARK: - Trim

struct TrimPanel: View {
    @Binding var draft: Clip
    let editor: EditorPlayer
    let sourceDuration: Double?
    let canTrim: Bool
    let onSplit: () -> Void

    private var maxTime: Double { max(draft.endTime + 1, sourceDuration ?? draft.endTime + 60) }

    var body: some View {
        PanelSection(title: "Length \(Format.duration(draft.duration))") {
            if canTrim {
                SliderRow(label: "Start", value: $draft.startTime, range: 0...max(0.1, draft.endTime - 3), step: 0.1,
                          format: Format.tenths)
                SliderRow(label: "End", value: $draft.endTime, range: min(draft.startTime + 3, maxTime)...maxTime, step: 0.1,
                          format: Format.tenths)
                HStack {
                    Button("Start at playhead") {
                        if editor.time < draft.endTime - 3 { draft.startTime = editor.time }
                    }
                    Spacer()
                    Button("End at playhead") {
                        if editor.time > draft.startTime + 3 { draft.endTime = editor.time }
                    }
                }
                .font(.subheadline.weight(.semibold))
                .buttonStyle(.bordered)
            } else {
                Text("This video was uploaded in parts, so it can't be re-trimmed on the phone. You can still edit captions, text and style.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
        }
        if canTrim {
            PanelSection(title: "Split") {
                Text("Splits the clip at the playhead into two clips. Both re-render.")
                    .font(.footnote).foregroundStyle(.secondary)
                Button(action: onSplit) {
                    Label("Split at \(Format.duration(editor.clipTime))", systemImage: "scissors")
                }
                .buttonStyle(.bordered)
            }
        }
    }
}

// MARK: - Captions

struct CaptionsPanel: View {
    @Binding var draft: Clip
    @Binding var cues: [Cue]
    @Binding var cuesEdited: Bool
    let editor: EditorPlayer

    var body: some View {
        PanelSection(title: "Caption style") {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(EditorOptions.captionStyles, id: \.key) { style in
                        Chip(label: style.label, selected: draft.captionStyle == style.key) {
                            draft.captionStyle = style.key
                        }
                    }
                }
            }
            Picker("Font", selection: $draft.captionFont) {
                ForEach(EditorOptions.fonts, id: \.self) { Text(EditorOptions.fontLabel($0)).tag($0) }
            }
            .pickerStyle(.navigationLink)
            ColorPicker("Text colour", selection: hexColor($draft.captionColor), supportsOpacity: false)
            Picker("Animation", selection: $draft.captionAnim) {
                ForEach(EditorOptions.animations, id: \.key) { Text($0.label).tag($0.key) }
            }
        }

        PanelSection(title: "Placement") {
            Picker("Position", selection: positionBinding) {
                Text("Top").tag("top")
                Text("Middle").tag("middle")
                Text("Bottom").tag("bottom")
            }
            .pickerStyle(.segmented)
            SliderRow(label: "Size", value: $draft.captionSize, range: 0...200,
                      format: { $0 < 1 ? "Auto" : "\(Int($0))" })
            SliderRow(label: "Width", value: $draft.captionWidth, range: 20...100, format: { "\(Int($0))%" })
            SliderRow(label: "Letter spacing", value: $draft.captionLetterSpacing, range: -10...100)
            Stepper(value: $draft.captionWords, in: 0...12) {
                HStack {
                    Text("Words per screen")
                    Spacer()
                    Text(draft.captionWords < 1 ? "Off" : "\(Int(draft.captionWords))").foregroundStyle(.secondary)
                }
            }
        }

        PanelSection(title: "Caption lines") {
            if cues.isEmpty {
                Text("No captions yet. They're generated when the clip renders.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            ForEach($cues) { $cue in
                HStack(alignment: .top, spacing: 10) {
                    Button {
                        editor.seek(to: (editor.isSource ? draft.startTime : 0) + cue.start)
                    } label: {
                        Text(Format.duration(cue.start)).font(.caption.monospacedDigit())
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    TextField("Caption", text: $cue.text, axis: .vertical)
                        .onChange(of: cue.text) { _, _ in cuesEdited = true }
                    Button(role: .destructive) {
                        cues.removeAll { $0.id == cue.id }
                        cuesEdited = true
                    } label: { Image(systemName: "minus.circle") }
                    .buttonStyle(.borderless)
                    .accessibilityLabel("Delete line")
                }
                Divider()
            }
            if cuesEdited {
                Button("Reset to auto captions") {
                    cues = []
                    cuesEdited = true
                }
                .font(.footnote)
                .foregroundStyle(.secondary)
            }
        }
    }

    /// Picking a preset position clears any free placement.
    private var positionBinding: Binding<String> {
        Binding(
            get: { draft.captionPosition },
            set: {
                draft.captionPosition = $0
                draft.captionX = nil
                draft.captionY = nil
            }
        )
    }
}

// MARK: - Text overlays

struct TextOverlaysPanel: View {
    @Binding var draft: Clip
    let editor: EditorPlayer

    var body: some View {
        PanelSection(title: "Text overlays (\(draft.textOverlays.count)/10)") {
            ForEach($draft.textOverlays) { $overlay in
                OverlayEditor(overlay: $overlay, clipDuration: draft.duration) {
                    draft.textOverlays.removeAll { $0.id == overlay.id }
                }
                Divider()
            }
            Button {
                var o = TextOverlay()
                let length = min(3, draft.duration)
                let start = min(max(0, editor.clipTime), max(0, draft.duration - length))
                o.start = (start * 100).rounded() / 100
                o.end = ((start + length) * 100).rounded() / 100
                draft.textOverlays.append(o)
            } label: { Label("Add text", systemImage: "plus") }
            .buttonStyle(.borderedProminent)
            .disabled(draft.textOverlays.count >= 10)
        }
    }
}

private struct OverlayEditor: View {
    @Binding var overlay: TextOverlay
    let clipDuration: Double
    let onDelete: () -> Void

    private var timed: Binding<Bool> {
        Binding(
            get: { overlay.start != nil && overlay.end != nil },
            set: { on in
                overlay.start = on ? 0 : nil
                overlay.end = on ? min(3, clipDuration) : nil
            }
        )
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                TextField("Text", text: $overlay.text, axis: .vertical).font(.headline)
                Button(role: .destructive, action: onDelete) { Image(systemName: "trash") }
                    .buttonStyle(.borderless)
            }
            HStack {
                ColorPicker("Colour", selection: hexColor($overlay.color), supportsOpacity: false)
                Toggle("Bold", isOn: $overlay.bold).fixedSize()
                Toggle("Box", isOn: $overlay.bg).fixedSize()
            }
            .font(.subheadline)
            SliderRow(label: "Size", value: $overlay.size, range: 20...200)
            SliderRow(label: "Horizontal", value: $overlay.x, range: 0...100, format: { "\(Int($0))%" })
            SliderRow(label: "Vertical", value: $overlay.y, range: 0...100, format: { "\(Int($0))%" })
            Toggle("Only part of the clip", isOn: timed).font(.subheadline)
            if let start = overlay.start, let end = overlay.end, clipDuration > 0.2 {
                SliderRow(label: "From",
                          value: Binding(get: { start }, set: { overlay.start = min($0, end - 0.1) }),
                          range: 0...max(0.1, clipDuration - 0.1), step: 0.1,
                          format: { Format.duration($0) })
                SliderRow(label: "To",
                          value: Binding(get: { end }, set: { overlay.end = max($0, start + 0.1) }),
                          range: 0.1...max(0.2, clipDuration), step: 0.1,
                          format: { Format.duration($0) })
            }
        }
    }
}

// MARK: - Brand (stroke + shadow)

struct BrandPanel: View {
    @Binding var draft: Clip

    var body: some View {
        PanelSection(title: "Outline") {
            Toggle("Caption outline", isOn: $draft.captionStroke).tint(Color.brand)
            if draft.captionStroke {
                ColorPicker("Outline colour", selection: hexColor($draft.captionStrokeColor), supportsOpacity: false)
                SliderRow(label: "Outline size", value: $draft.captionStrokeSize, range: 1...10)
            }
        }
        PanelSection(title: "Shadow") {
            Toggle("Caption shadow", isOn: $draft.captionShadow).tint(Color.brand)
            if draft.captionShadow {
                ColorPicker("Shadow colour", selection: hexColor($draft.captionShadowColor), supportsOpacity: false)
                SliderRow(label: "Shadow size", value: $draft.captionShadowSize, range: 1...10)
            }
        }
    }
}

// MARK: - Canvas (frame + b-roll)

struct CanvasPanel: View {
    @Binding var draft: Clip
    let clipId: String
    @State private var brollBusy = false
    @State private var alert: AlertMessage?

    private var brollOn: Bool { draft.brollJson.map { !$0.isEmpty } ?? true }

    var body: some View {
        PanelSection(title: "Canvas") {
            Picker("Aspect", selection: $draft.outputAspect) {
                Text("9:16").tag("9:16")
                Text("1:1").tag("1:1")
                Text("16:9").tag("16:9")
            }
            .pickerStyle(.segmented)
            Picker("Fit", selection: $draft.videoFit) {
                Text("Fill").tag("cover")
                Text("Fit").tag("contain")
            }
            .pickerStyle(.segmented)
            if draft.videoFit == "contain" {
                Toggle("Blurred background", isOn: $draft.videoBackgroundBlur).tint(Color.brand)
            }
            SliderRow(label: "Zoom", value: $draft.videoScale, range: 50...300, format: { "\(Int($0))%" })
            SliderRow(label: "Move horizontally", value: $draft.videoX, range: -50...50)
            SliderRow(label: "Move vertically", value: $draft.videoY, range: -50...50)
            Picker("Rotate", selection: $draft.videoRotate) {
                Text("0°").tag(0.0)
                Text("90°").tag(90.0)
                Text("180°").tag(180.0)
                Text("270°").tag(270.0)
            }
            .pickerStyle(.segmented)
            Picker("Flip", selection: $draft.videoFlip) {
                Text("No flip").tag("none")
                Text("Horizontal").tag("h")
                Text("Vertical").tag("v")
            }
            .pickerStyle(.segmented)
        }

        PanelSection(title: "B-roll") {
            HStack {
                Toggle("AI b-roll", isOn: Binding(get: { brollOn }, set: setBroll)).tint(Color.brand)
                if brollBusy { ProgressView().padding(.leading, 6) }
            }
            .disabled(brollBusy)
            Text("Stock footage cut-ins chosen by AI. Takes effect on the next render.")
                .font(.footnote).foregroundStyle(.secondary)
        }
        .errorAlert($alert)
    }

    private func setBroll(_ on: Bool) {
        brollBusy = true
        Task {
            struct Response: Decodable { let brollJson: [BrollSegment]? }
            do {
                let response: Response = try await API.shared.send(
                    "/api/clips/\(clipId)/broll", body: ["mode": on ? "auto" : "none"]
                )
                draft.brollJson = response.brollJson
            } catch {
                alert = AlertMessage("Couldn't change b-roll", error)
            }
            brollBusy = false
        }
    }
}

// MARK: - Adjust

struct AdjustPanel: View {
    @Binding var draft: Clip

    var body: some View {
        PanelSection(title: "Adjust") {
            SliderRow(label: "Volume", value: $draft.videoVolume, range: 0...2, step: 0.05,
                      format: { "\(Int(($0 * 100).rounded()))%" })
            SliderRow(label: "Brightness", value: $draft.videoBrightness, range: -50...50)
            SliderRow(label: "Contrast", value: $draft.videoContrast, range: -50...50)
            SliderRow(label: "Saturation", value: $draft.videoSaturation, range: -100...100)
            Button("Reset adjustments") {
                draft.videoVolume = 1
                draft.videoBrightness = 0
                draft.videoContrast = 0
                draft.videoSaturation = 0
            }
            .font(.footnote)
        }
    }
}

// MARK: - Audio (project music)

struct MusicChoice: Equatable {
    let title: String
    let artist: String?
}

struct AudioPanel: View {
    let clipId: String
    let project: ProjectDetail
    /// Owned by the editor so the timeline's music row updates immediately.
    @Binding var music: MusicChoice?

    @State private var mood = "background"
    @State private var query = ""
    @State private var tracks: [MusicTrack] = []
    @State private var configured = true
    @State private var loading = false
    @State private var previewing: String?
    @State private var previewPlayer = AVPlayer()
    @State private var busy = false
    @State private var alert: AlertMessage?

    var body: some View {
        PanelSection(title: "Music for this project") {
            if let music {
                Label("\(music.title)\(music.artist.map { " — \($0)" } ?? "")", systemImage: "music.note")
                    .font(.subheadline)
            } else {
                Text("No music yet.").font(.subheadline).foregroundStyle(.secondary)
            }
            Button {
                pickWithAI()
            } label: {
                Label("Let AI pick a track", systemImage: "sparkles")
            }
            .buttonStyle(.bordered)
            .disabled(busy)
            Text("AI picks use credits. Music plays under every clip in the project once it re-renders.")
                .font(.footnote).foregroundStyle(.secondary)
        }

        PanelSection(title: "Browse") {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(EditorOptions.musicMoods, id: \.self) { m in
                        Chip(label: m.capitalized, selected: mood == m) { mood = m }
                    }
                }
            }
            TextField("Search tracks", text: $query)
                .submitLabel(.search)
                .onSubmit { Task { await loadTracks() } }
                .fieldStyle()
            if loading {
                ProgressView().frame(maxWidth: .infinity)
            } else if !configured {
                Text("The music catalog isn't set up on the server.").font(.footnote).foregroundStyle(.secondary)
            } else {
                ForEach(tracks) { track in trackRow(track) }
            }
        }
        .task(id: mood) { await loadTracks() }
        .onDisappear { previewPlayer.pause() }
        .errorAlert($alert)
    }

    private func trackRow(_ track: MusicTrack) -> some View {
        HStack(spacing: 12) {
            Button {
                togglePreview(track)
            } label: {
                Image(systemName: previewing == track.id ? "pause.circle.fill" : "play.circle.fill")
                    .font(.title2)
            }
            .buttonStyle(.borderless)
            VStack(alignment: .leading, spacing: 2) {
                Text(track.name).font(.subheadline.weight(.medium)).lineLimit(1)
                Text([track.artist, Format.duration(track.duration)].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer()
            Button("Use") { use(track) }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(busy)
        }
    }

    private func loadTracks() async {
        struct Response: Decodable { let configured: Bool; let tracks: [MusicTrack] }
        loading = true
        let q = query.trimmed.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
        do {
            let response: Response = try await API.shared.get("/api/music?mood=\(mood)&q=\(q)")
            configured = response.configured
            tracks = response.tracks
        } catch {
            alert = AlertMessage("Couldn't load music", error)
        }
        loading = false
    }

    private func togglePreview(_ track: MusicTrack) {
        if previewing == track.id {
            previewPlayer.pause()
            previewing = nil
            return
        }
        guard let url = URL(string: track.audio) else { return }
        previewPlayer.replaceCurrentItem(with: AVPlayerItem(url: url))
        previewPlayer.play()
        previewing = track.id
    }

    private func use(_ track: MusicTrack) {
        busy = true
        Task {
            do {
                try await API.shared.perform("/api/projects/\(project.id)/music", body: [
                    "music_url": track.audio,
                    "music_title": track.name,
                    "music_artist": track.artist,
                    "music_mood": mood,
                ])
                music = MusicChoice(title: track.name, artist: track.artist.nilIfBlank)
            } catch {
                alert = AlertMessage("Couldn't set the music", error)
            }
            busy = false
        }
    }

    private func pickWithAI() {
        busy = true
        Task {
            struct Response: Decodable {
                struct Track: Decodable { let name: String; let artist: String? }
                let track: Track
            }
            do {
                let response: Response = try await API.shared.send("/api/clips/\(clipId)/music/ai")
                music = MusicChoice(title: response.track.name, artist: response.track.artist)
            } catch {
                alert = AlertMessage("Couldn't pick music", error)
            }
            busy = false
        }
    }
}
