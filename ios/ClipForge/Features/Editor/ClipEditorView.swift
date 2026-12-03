import UIKit
import SwiftUI

/// Loads everything the editor needs, then hands off to EditorScreen.
struct ClipEditorView: View {
    let clipId: String
    let projectId: String

    @State private var loaded: EditorData?
    @State private var error: String?

    struct EditorData {
        let clip: Clip
        let project: ProjectDetail
        let cues: [Cue]
        let videoURL: URL
        let isSource: Bool
        let sourceDuration: Double?
        let thumbnailURL: URL?
    }

    var body: some View {
        Group {
            if let loaded {
                EditorScreen(data: loaded)
            } else if let error {
                ContentUnavailableView {
                    Label("Couldn't open the editor", systemImage: "exclamationmark.triangle")
                } description: { Text(error) } actions: {
                    Button("Try again") { Task { await load() } }
                }
            } else {
                ProgressView("Loading editor…")
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.appBackground)
        .task { if loaded == nil { await load() } }
    }

    private func load() async {
        struct ProjectResponse: Decodable { let project: ProjectDetail }
        do {
            let response: ProjectResponse = try await API.shared.get("/api/projects/\(projectId)")
            guard let clip = response.project.clips.first(where: { $0.id == clipId }) else {
                throw APIError.server(message: "This clip no longer exists.", status: 404)
            }

            // Prefer the project source (lets you trim beyond the current
            // window); fall back to the rendered clip for split uploads.
            let source: SourcePlayback? = try? await API.shared.get("/api/clips/\(clipId)/source-playback")
            let playback: Playback? = try? await API.shared.get("/api/clips/\(clipId)/playback")
            let videoURL: URL
            let isSource: Bool
            if let s = source?.videoUrl, let url = URL(string: s) {
                videoURL = url
                isSource = true
            } else if let p = playback?.videoUrl, let url = URL(string: p) {
                videoURL = url
                isSource = false
            } else {
                throw APIError.server(message: "No video is available for this clip yet.", status: 409)
            }

            var cues: [Cue] = []
            if let override = clip.srtOverride?.nilIfBlank {
                cues = SRT.parse(override)
            } else if let srt = playback?.srtUrl, let url = URL(string: srt),
                      let result = try? await URLSession.shared.data(from: url) {
                cues = SRT.parse(String(decoding: result.0, as: UTF8.self))
            }

            loaded = EditorData(
                clip: clip, project: response.project, cues: cues, videoURL: videoURL,
                isSource: isSource, sourceDuration: source?.duration ?? response.project.durationSeconds,
                thumbnailURL: playback?.thumbnailUrl.flatMap { URL(string: $0) }
            )
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Bottom-bar tools, CapCut style. Split is a one-tap action; the rest open
/// a sheet that replaces the timeline.
private enum Tool: String, CaseIterable, Identifiable {
    case trim, split, text, captions, style, canvas, adjust, audio
    var id: String { rawValue }

    var title: String {
        switch self {
        case .trim: return "Trim"
        case .split: return "Split"
        case .text: return "Text"
        case .captions: return "Captions"
        case .style: return "Style"
        case .canvas: return "Canvas"
        case .adjust: return "Adjust"
        case .audio: return "Audio"
        }
    }

    var icon: String {
        switch self {
        case .trim: return "scissors"
        case .split: return "square.split.2x1"
        case .text: return "textformat"
        case .captions: return "captions.bubble"
        case .style: return "paintbrush.pointed"
        case .canvas: return "aspectratio"
        case .adjust: return "slider.horizontal.3"
        case .audio: return "music.note"
        }
    }
}

/// What undo/redo restores. B-roll is left out: it's changed on the server
/// immediately, so undoing it locally would only make the toggle lie.
private struct EditState: Equatable {
    var draft: Clip
    var cues: [Cue]
    var cuesEdited: Bool
}

struct EditorScreen: View {
    let data: ClipEditorView.EditorData

    @Environment(\.dismiss) private var dismiss
    @Environment(TabChrome.self) private var chrome: TabChrome?
    @State private var draft: Clip
    @State private var cues: [Cue]
    @State private var cuesEdited = false
    @State private var editor = EditorPlayer()
    @State private var tool: Tool?
    @State private var saving = false
    @State private var alert: AlertMessage?
    @State private var confirmDiscard = false
    @State private var confirmSplit = false
    @State private var unmutedVolume: Double = 1
    @State private var zoom: CGFloat = 48
    @State private var music: MusicChoice?

    // Undo/redo: edits are committed after a short pause, so a slider drag
    // or a trim-handle drag is one step, not hundreds.
    @State private var undoStack: [EditState] = []
    @State private var redoStack: [EditState] = []
    @State private var committed: EditState
    @State private var pendingCommit: Task<Void, Never>?

    init(data: ClipEditorView.EditorData) {
        self.data = data
        _draft = State(initialValue: data.clip)
        _cues = State(initialValue: data.cues)
        var initial = data.clip
        initial.brollJson = nil
        _committed = State(initialValue: EditState(draft: initial, cues: data.cues, cuesEdited: false))
        _music = State(initialValue: data.project.musicTitle.map { MusicChoice(title: $0, artist: data.project.musicArtist) })
    }

    private var snapshot: EditState {
        var d = draft
        d.brollJson = nil
        return EditState(draft: d, cues: cues, cuesEdited: cuesEdited)
    }

    private var dirty: Bool { draft != data.clip || cuesEdited }

    private var tools: [Tool] {
        data.isSource ? Tool.allCases : Tool.allCases.filter { $0 != .split }
    }

    var body: some View {
        VStack(spacing: 0) {
            topBar
            preview
            playBar
            if let tool {
                toolSheet(tool)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            } else {
                timeline
                toolBar
            }
        }
        .animation(.snappy(duration: 0.25), value: tool)
        .background(Color.black.ignoresSafeArea())
        .tint(Color.brand)
        .preferredColorScheme(.dark)
        .toolbar(.hidden, for: .navigationBar)
        .toolbar(.hidden, for: .tabBar)
        .confirmationDialog("Discard your changes?", isPresented: $confirmDiscard, titleVisibility: .visible) {
            Button("Discard changes", role: .destructive) { dismiss() }
        }
        .confirmationDialog("Split at \(Format.duration(editor.clipTime))?", isPresented: $confirmSplit,
                            titleVisibility: .visible) {
            Button("Split into two clips") { split() }
        } message: {
            Text("Both parts re-render. Unsaved style changes aren't applied to them.")
        }
        .onAppear {
            editor.load(url: data.videoURL, isSource: data.isSource,
                        window: data.clip.startTime...max(data.clip.startTime + 0.1, data.clip.endTime))
            chrome?.hiddenBy.insert("editor")
            if draft.videoVolume > 0 { unmutedVolume = draft.videoVolume }
            editor.player.volume = Float(min(1, max(0, draft.videoVolume)))
        }
        .onChange(of: draft.videoVolume) { _, v in editor.player.volume = Float(min(1, max(0, v))) }
        .onChange(of: snapshot) { _, _ in scheduleCommit() }
        .onDisappear {
            chrome?.hiddenBy.remove("editor")
            editor.stop()
            pendingCommit?.cancel()
        }
        .onChange(of: draft.startTime) { _, _ in updateWindow() }
        .onChange(of: draft.endTime) { _, _ in updateWindow() }
        .errorAlert($alert)
    }

    // MARK: Layout

    private var topBar: some View {
        HStack(spacing: 10) {
            Button {
                if dirty { confirmDiscard = true } else { dismiss() }
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 17, weight: .semibold))
                    .frame(width: 40, height: 40)
            }
            .accessibilityLabel("Close editor")

            Spacer()

            Button { tool = .canvas } label: {
                HStack(spacing: 3) {
                    Text(draft.outputAspect)
                    Image(systemName: "chevron.down").font(.system(size: 9, weight: .bold))
                }
                .font(.system(size: 13, weight: .semibold))
                .padding(.horizontal, 10)
                .frame(height: 30)
                .background(Color.surfaceHigh, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
            }
            .accessibilityLabel("Aspect ratio \(draft.outputAspect)")

            Menu {
                Button { duplicate() } label: { Label("Duplicate clip", systemImage: "plus.square.on.square") }
                Button { regenerate() } label: { Label("Re-render as saved", systemImage: "arrow.clockwise") }
            } label: {
                Image(systemName: "ellipsis")
                    .font(.system(size: 17, weight: .semibold))
                    .frame(width: 36, height: 40)
            }
            .disabled(saving)

            Button { save() } label: {
                Group {
                    if saving {
                        ProgressView().tint(.white)
                    } else {
                        Text("Render").font(.system(size: 15, weight: .bold))
                    }
                }
                .foregroundStyle(.white)
                .frame(width: 84, height: 32)
                .background(Color.brand, in: Capsule())
                .opacity(dirty || saving ? 1 : 0.4)
            }
            .disabled(!dirty || saving)
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 8)
        .frame(height: 50)
    }

    private var preview: some View {
        EditorCanvas(clip: draft, cues: cues, editor: editor)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .padding(.vertical, 6)
            .background(Color.black)
            .layoutPriority(-1)
    }

    private var playBar: some View {
        let total: Double = draft.duration
        let now: Double = min(max(0, editor.clipTime), total)
        return ZStack {
            HStack(spacing: 2) {
                Text("\(EditorTimeline.timecode(now)) / \(EditorTimeline.timecode(total))")
                    .font(.system(size: 12, weight: .medium).monospacedDigit())
                    .foregroundStyle(.white.opacity(0.85))
                Spacer()
                Button(action: undo) {
                    Image(systemName: "arrow.uturn.backward")
                        .font(.system(size: 16, weight: .medium))
                        .frame(width: 40, height: 40)
                }
                .disabled(undoStack.isEmpty && snapshot == committed)
                .accessibilityLabel("Undo")
                Button(action: redo) {
                    Image(systemName: "arrow.uturn.forward")
                        .font(.system(size: 16, weight: .medium))
                        .frame(width: 40, height: 40)
                }
                .disabled(redoStack.isEmpty)
                .accessibilityLabel("Redo")
            }
            .foregroundStyle(.white)
            Button { editor.toggle() } label: {
                Image(systemName: editor.isPlaying ? "pause.fill" : "play.fill")
                    .font(.system(size: 20))
                    .foregroundStyle(.white)
                    .frame(width: 44, height: 40)
            }
            .accessibilityLabel(editor.isPlaying ? "Pause" : "Play")
        }
        .padding(.horizontal, 14)
        .frame(height: 44)
        .background(Color.appBackground)
    }

    private var timeline: some View {
        EditorTimeline(
            editor: editor,
            videoURL: data.videoURL,
            fallbackThumbnail: data.thumbnailURL,
            isSource: data.isSource,
            sourceDuration: data.sourceDuration,
            startTime: $draft.startTime,
            endTime: $draft.endTime,
            pps: $zoom,
            cues: cues,
            overlays: draft.textOverlays,
            musicTitle: music?.title,
            muted: draft.videoVolume <= 0.001,
            onToggleMute: toggleMute,
            onVideo: { tool = .trim },
            onCaptions: { tool = .captions },
            onText: { tool = .text },
            onAudio: { tool = .audio }
        )
        .frame(height: 196)
        .background(Color.appBackground)
    }

    private var toolBar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 4) {
                ForEach(tools) { t in
                    Button {
                        if t == .split { confirmSplit = true } else { tool = t }
                    } label: {
                        VStack(spacing: 5) {
                            Image(systemName: t.icon).font(.system(size: 20))
                            Text(t.title).font(.system(size: 11, weight: .medium))
                        }
                        .foregroundStyle(.white)
                        .frame(width: 64, height: 58)
                    }
                    .buttonStyle(.plain)
                    .disabled(saving)
                }
            }
            .padding(.horizontal, 8)
        }
        .frame(height: 70)
        .background(Color.black)
    }

    private func toolSheet(_ t: Tool) -> some View {
        VStack(spacing: 0) {
            ZStack {
                Text(t.title).font(.system(size: 15, weight: .semibold))
                HStack {
                    Spacer()
                    Button { tool = nil } label: {
                        Image(systemName: "checkmark")
                            .font(.system(size: 15, weight: .bold))
                            .foregroundStyle(.white)
                            .frame(width: 32, height: 32)
                            .background(Color.brand, in: Circle())
                    }
                    .accessibilityLabel("Done")
                }
            }
            .padding(.horizontal, 14)
            .frame(height: 48)

            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    switch t {
                    case .trim, .split:
                        TrimPanel(draft: $draft, editor: editor, sourceDuration: data.sourceDuration,
                                  canTrim: data.isSource, onSplit: { confirmSplit = true })
                    case .text:
                        TextOverlaysPanel(draft: $draft, editor: editor)
                    case .captions:
                        CaptionsPanel(draft: $draft, cues: $cues, cuesEdited: $cuesEdited, editor: editor)
                    case .style:
                        BrandPanel(draft: $draft)
                    case .canvas:
                        CanvasPanel(draft: $draft, clipId: draft.id)
                    case .adjust:
                        AdjustPanel(draft: $draft)
                    case .audio:
                        AudioPanel(clipId: draft.id, project: data.project, music: $music)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.bottom, 24)
            }
        }
        .frame(height: 360)
        .background(
            UnevenRoundedRectangle(topLeadingRadius: 16, topTrailingRadius: 16, style: .continuous)
                .fill(Color.appBackground)
                .ignoresSafeArea(edges: .bottom)
        )
    }

    // MARK: Undo / redo

    private func scheduleCommit() {
        pendingCommit?.cancel()
        pendingCommit = Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(450))
            if Task.isCancelled { return }
            commit()
        }
    }

    /// Record the current state as an undo step if it changed.
    private func commit() {
        let now = snapshot
        guard now != committed else { return }
        undoStack.append(committed)
        if undoStack.count > 60 { undoStack.removeFirst() }
        redoStack.removeAll()
        committed = now
    }

    private func undo() {
        pendingCommit?.cancel()
        commit()
        guard let previous = undoStack.popLast() else { return }
        redoStack.append(committed)
        restore(previous)
    }

    private func redo() {
        pendingCommit?.cancel()
        commit()
        guard let next = redoStack.popLast() else { return }
        undoStack.append(committed)
        restore(next)
    }

    private func restore(_ state: EditState) {
        var d = state.draft
        d.brollJson = draft.brollJson
        draft = d
        cues = state.cues
        cuesEdited = state.cuesEdited
        committed = state
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
    }

    private func toggleMute() {
        if draft.videoVolume > 0.001 {
            unmutedVolume = draft.videoVolume
            draft.videoVolume = 0
        } else {
            draft.videoVolume = unmutedVolume > 0.001 ? unmutedVolume : 1
        }
    }

    private func updateWindow() {
        guard draft.endTime > draft.startTime else { return }
        editor.window = draft.startTime...draft.endTime
    }

    // MARK: Actions

    private func save() {
        guard draft.endTime - draft.startTime >= 3 else {
            alert = AlertMessage(title: "Too short", message: "A clip must be at least 3 seconds long.")
            return
        }
        if cuesEdited, cues.contains(where: { $0.text.trimmed.isEmpty }) {
            alert = AlertMessage(title: "Empty caption line", message: "Caption lines can't be empty. Delete the line instead.")
            return
        }
        let body = draft.editBody(original: data.clip, cues: cuesEdited ? cues : nil, sourceDuration: data.sourceDuration)
        perform {
            try await API.shared.perform("/api/clips/\(draft.id)/edit", body: body)
        }
    }

    private func split() {
        let at = editor.time
        guard at > draft.startTime + 3, at < draft.endTime - 3 else {
            alert = AlertMessage(title: "Can't split here",
                                 message: "Move the playhead so both parts are at least 3 seconds long.")
            return
        }
        let parts = SRT.split(cues, at: at - draft.startTime)
        var body: [String: Any] = ["at": (at * 100).rounded() / 100]
        if !parts.part1.isEmpty { body["srt_part1"] = SRT.serialize(parts.part1) }
        if !parts.part2.isEmpty { body["srt_part2"] = SRT.serialize(parts.part2) }
        perform { try await API.shared.perform("/api/clips/\(draft.id)/split", body: body) }
    }

    private func duplicate() {
        perform { try await API.shared.perform("/api/clips/\(draft.id)/duplicate") }
    }

    /// Re-render with the saved look (e.g. after a failed render).
    private func regenerate() {
        var body = data.clip.editBody(original: data.clip, cues: nil, sourceDuration: data.sourceDuration)
        for key in ["text_overlays", "start_time", "end_time", "title", "srt_content"] { body[key] = nil }
        if body["caption_style"] == nil { body["caption_style"] = "classic" }
        perform { try await API.shared.perform("/api/clips/\(draft.id)/regenerate", body: body) }
    }

    /// Run a render-starting request, then go back to the project, where
    /// the clip shows "Rendering".
    private func perform(_ work: @escaping () async throws -> Void) {
        saving = true
        Task {
            do {
                try await work()
                await PlaybackCache.shared.invalidate(draft.id)
                ClipFiles.forget(draft.id)
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                dismiss()
            } catch {
                alert = AlertMessage("Couldn't start the render", error)
            }
            saving = false
        }
    }
}
