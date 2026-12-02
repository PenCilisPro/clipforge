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
                isSource: isSource, sourceDuration: source?.duration ?? response.project.durationSeconds
            )
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

private enum Panel: String, CaseIterable, Identifiable {
    case trim = "Trim", text = "Text", brand = "Brand", frame = "Frame", audio = "Audio"
    var id: String { rawValue }
    var icon: String {
        switch self {
        case .trim: return "timeline.selection"
        case .text: return "textformat"
        case .brand: return "paintbrush"
        case .frame: return "crop"
        case .audio: return "music.note"
        }
    }
}

struct EditorScreen: View {
    let data: ClipEditorView.EditorData

    @Environment(\.dismiss) private var dismiss
    @State private var draft: Clip
    @State private var cues: [Cue]
    @State private var cuesEdited = false
    @State private var editor = EditorPlayer()
    @State private var panel: Panel = .text
    @State private var saving = false
    @State private var alert: AlertMessage?
    @State private var confirmDiscard = false

    init(data: ClipEditorView.EditorData) {
        self.data = data
        _draft = State(initialValue: data.clip)
        _cues = State(initialValue: data.cues)
    }

    private var dirty: Bool { draft != data.clip || cuesEdited }

    var body: some View {
        VStack(spacing: 0) {
            EditorCanvas(clip: draft, cues: cues, editor: editor)
                .frame(maxHeight: 360)
                .padding(.horizontal)
                .padding(.top, 8)

            Picker("Panel", selection: $panel) {
                ForEach(Panel.allCases) { p in Label(p.rawValue, systemImage: p.icon).tag(p) }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal)
            .padding(.vertical, 10)

            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    switch panel {
                    case .trim:
                        TrimPanel(draft: $draft, editor: editor, sourceDuration: data.sourceDuration,
                                  canTrim: data.isSource, onSplit: split)
                    case .text:
                        TextPanel(draft: $draft, cues: $cues, cuesEdited: $cuesEdited, editor: editor)
                    case .brand:
                        BrandPanel(draft: $draft)
                    case .frame:
                        FramePanel(draft: $draft, clipId: draft.id)
                    case .audio:
                        AudioPanel(clipId: draft.id, project: data.project)
                    }
                }
                .padding(.horizontal)
                .padding(.bottom, 24)
            }
        }
        .background(Color.appBackground)
        .navigationTitle("Edit clip")
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(dirty)
        .toolbar {
            if dirty {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Cancel") { confirmDiscard = true }
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button { duplicate() } label: { Label("Duplicate clip", systemImage: "plus.square.on.square") }
                    Button { regenerate() } label: { Label("Re-render as saved", systemImage: "arrow.clockwise") }
                } label: { Image(systemName: "ellipsis.circle") }
                .disabled(saving)
            }
            ToolbarItem(placement: .topBarTrailing) {
                if saving { ProgressView() } else {
                    Button("Render") { save() }.fontWeight(.semibold).disabled(!dirty)
                }
            }
        }
        .confirmationDialog("Discard your changes?", isPresented: $confirmDiscard, titleVisibility: .visible) {
            Button("Discard changes", role: .destructive) { dismiss() }
        }
        .onAppear {
            editor.load(url: data.videoURL, isSource: data.isSource,
                        window: data.clip.startTime...max(data.clip.startTime + 0.1, data.clip.endTime))
        }
        .onDisappear { editor.stop() }
        .onChange(of: draft.startTime) { _, _ in updateWindow() }
        .onChange(of: draft.endTime) { _, _ in updateWindow() }
        .errorAlert($alert)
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
