import SwiftUI

struct ProjectDetailView: View {
    let projectId: String

    @Environment(\.dismiss) private var dismiss
    @State private var project: ProjectDetail?
    @State private var error: String?
    @State private var playerStart: PlayerStart?
    @State private var share: ShareItem?
    @State private var alert: AlertMessage?
    @State private var working = false
    @State private var confirmDelete = false
    @State private var editingClipId: String?
    @State private var schedulingClip: Clip?

    struct PlayerStart: Identifiable { let id: String }

    var body: some View {
        Group {
            if let project {
                content(project)
            } else if let error {
                ContentUnavailableView {
                    Label("Couldn't open this project", systemImage: "exclamationmark.triangle")
                } description: { Text(error) } actions: {
                    Button("Try again") { Task { await load() } }
                }
            } else {
                ProgressView()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.appBackground)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbar }
        .task { await poll() }
        .fullScreenCover(item: $playerStart) { start in
            if let project {
                ClipPlayerView(clips: project.sortedClips.filter(\.isReady), startClipId: start.id)
            }
        }
        .sheet(item: $share) { item in ShareSheet(items: item.items).presentationDetents([.medium, .large]) }
        .sheet(item: $schedulingClip) { clip in ScheduleSheet(clip: clip) }
        .confirmationDialog("Delete this project?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete project", role: .destructive, action: deleteProject)
        } message: {
            Text("Its clips are deleted too. This can't be undone.")
        }
        .navigationDestination(item: $editingClipId) { clipId in
            ClipEditorView(clipId: clipId, projectId: projectId)
        }
        .errorAlert($alert)
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            Menu {
                if project?.projectMode == "transcript" || project?.status == "done" {
                    Button { shareTranscript() } label: { Label("Share transcript", systemImage: "doc.text") }
                }
                Button(role: .destructive) { confirmDelete = true } label: {
                    Label("Delete project", systemImage: "trash")
                }
            } label: {
                if working { ProgressView() } else { Image(systemName: "ellipsis.circle") }
            }
        }
    }

    private func content(_ project: ProjectDetail) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                Text(project.displayTitle)
                    .font(.system(size: 26, weight: .heavy))
                    .tracking(-0.4)
                HStack(spacing: 10) {
                    ProjectStatusPill(status: project.status, jobs: project.jobs)
                    Text([Format.duration(project.durationSeconds), Format.ago(project.createdAt)]
                        .filter { !$0.isEmpty }.joined(separator: " · "))
                        .font(.subheadline).foregroundStyle(.secondary)
                }
                .padding(.top, 10)

                if project.isBusy { PipelineView(project: project).padding(.top, 24) }

                if project.status == "failed" {
                    Label(project.errorMessage ?? "Something went wrong processing this video.",
                          systemImage: "exclamationmark.triangle.fill")
                        .font(.subheadline)
                        .foregroundStyle(.red)
                        .card(padding: 14)
                        .padding(.top, 20)
                }

                if project.projectMode == "transcript" {
                    if project.status == "done" {
                        Button { shareTranscript() } label: {
                            Label("Share transcript", systemImage: "square.and.arrow.up")
                        }
                        .buttonStyle(PrimaryButtonStyle())
                        .padding(.top, 24)
                    }
                } else if !project.clips.isEmpty {
                    clipsGrid(project)
                } else if project.status == "done" {
                    ContentUnavailableView("No clips found", systemImage: "film",
                                           description: Text("The AI didn't find strong standalone moments in this video."))
                        .padding(.top, 40)
                }

                if let music = project.musicTitle {
                    Label("Music: \(music)\(project.musicArtist.map { " — \($0)" } ?? "")", systemImage: "music.note")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .padding(.top, 24)
                }
            }
            .padding(16)
        }
        .refreshable { await load() }
    }

    private func clipsGrid(_ project: ProjectDetail) -> some View {
        let ready = project.clips.contains(where: \.isReady)
        return VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                Text("Clips").font(.title3.bold())
                Spacer()
                if ready, let first = project.sortedClips.first(where: \.isReady) {
                    Button("Play all") { playerStart = PlayerStart(id: first.id) }.fontWeight(.semibold)
                }
            }
            .padding(.top, 28)
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 20) {
                ForEach(project.sortedClips) { clip in
                    ClipTile(clip: clip)
                        .onTapGesture { if clip.isReady { playerStart = PlayerStart(id: clip.id) } }
                        .contextMenu { clipMenu(clip) }
                }
            }
        }
    }

    @ViewBuilder private func clipMenu(_ clip: Clip) -> some View {
        Button { editingClipId = clip.id } label: {
            Label("Edit", systemImage: "slider.horizontal.3")
        }
        if clip.isReady {
            Button { act { try await ClipFiles.saveToPhotos(clipId: clip.id) } } label: {
                Label("Save to Photos", systemImage: "square.and.arrow.down")
            }
            Button {
                act {
                    let url = try await ClipFiles.localFile(for: clip.id)
                    share = ShareItem(items: [url])
                }
            } label: { Label("Share", systemImage: "square.and.arrow.up") }
            Button { schedulingClip = clip } label: {
                Label("Schedule post", systemImage: "calendar.badge.plus")
            }
        }
        Button {
            act {
                try await API.shared.perform("/api/clips/\(clip.id)/duplicate")
                await load()
            }
        } label: { Label("Duplicate", systemImage: "plus.square.on.square") }
    }

    // MARK: Data

    private func load() async {
        struct Response: Decodable { let project: ProjectDetail }
        do {
            let response: Response = try await API.shared.get("/api/projects/\(projectId)")
            project = response.project
            error = nil
        } catch {
            if project == nil { self.error = error.localizedDescription }
        }
    }

    /// Refresh every 4 s while the pipeline or any render is running.
    private func poll() async {
        await load()
        while !Task.isCancelled {
            let busy = project.map { $0.isBusy || $0.clips.contains(where: \.isBusy) } ?? false
            try? await Task.sleep(for: .seconds(busy ? 4 : 20))
            if Task.isCancelled { break }
            await load()
        }
    }

    private func act(_ work: @escaping () async throws -> Void) {
        working = true
        Task {
            do { try await work() } catch { alert = AlertMessage("Something went wrong", error) }
            working = false
        }
    }

    private func shareTranscript() {
        act {
            let text = try await API.shared.text("/api/projects/\(projectId)/transcript?format=md")
            share = ShareItem(items: [text])
        }
    }

    private func deleteProject() {
        act {
            try await API.shared.perform("/api/projects/\(projectId)", method: "DELETE")
            dismiss()
        }
    }
}

/// Get video → Transcribe → Find moments → Render, driven by job rows.
struct PipelineView: View {
    let project: ProjectDetail

    private var steps: [(type: String, label: String)] {
        [("download", "Get video"), ("transcribe", "Transcribe"), ("analyze", "Find moments"), ("render", "Render")]
            .filter { !($0.0 == "download" && project.sourceType == "upload") }
            .filter { !($0.0 == "render" && project.projectMode == "transcript") }
            .map { (type: $0.0, label: $0.1) }
    }

    private func state(_ type: String) -> String {
        let jobs = project.jobs.filter { $0.jobType == type }
        if jobs.contains(where: { $0.status == "active" }) { return "active" }
        if jobs.contains(where: { $0.status == "failed" }) { return "failed" }
        if !jobs.isEmpty && jobs.allSatisfy({ $0.status == "completed" }) { return "done" }
        return "todo"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            ForEach(steps, id: \.type) { step in
                let s = state(step.type)
                HStack(spacing: 12) {
                    let ring: Color = s == "active" ? Color.brand : Color.secondary.opacity(0.4)
                    let fill: Color = s == "done" ? Color.success : Color.clear
                    ZStack {
                        Circle()
                            .strokeBorder(ring, lineWidth: 1.5)
                            .background(Circle().fill(fill))
                        if s == "done" {
                            Image(systemName: "checkmark").font(.caption2.bold())
                        } else if s == "active" {
                            ProgressView().controlSize(.mini)
                        } else if s == "failed" {
                            Image(systemName: "xmark").font(.caption2.bold()).foregroundStyle(.red)
                        }
                    }
                    .frame(width: 22, height: 22)
                    Text(step.label)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(s == "todo" ? .tertiary : .primary)
                }
            }
            Text("You can leave this screen. Long videos take a few minutes.")
                .font(.footnote).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }
}

/// Shorts-style 9:16 tile: frame, score, length, title.
struct ClipTile: View {
    let clip: Clip
    @State private var thumbnail: URL?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ZStack {
                Color.surface
                if let thumbnail {
                    AsyncImage(url: thumbnail) { image in
                        image.resizable().scaledToFill()
                    } placeholder: { Color.surface }
                } else if clip.isBusy {
                    VStack(spacing: 8) {
                        ProgressView()
                        Text(clip.status == "queued" ? "Queued" : "Rendering").font(.caption).foregroundStyle(.secondary)
                    }
                } else if clip.status == "failed" {
                    VStack(spacing: 8) {
                        Image(systemName: "exclamationmark.triangle").foregroundStyle(.red)
                        Text("Render failed").font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            .aspectRatio(9 / 16, contentMode: .fit)
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(alignment: .topLeading) {
                if let score = clip.viralityScore {
                    badge(Label("\(Int(score))", systemImage: "flame.fill"))
                }
            }
            .overlay(alignment: .bottomTrailing) {
                badge(Text(Format.duration(clip.duration)).monospacedDigit())
            }
            Text(clip.displayTitle)
                .font(.footnote.weight(.medium))
                .lineLimit(2)
        }
        .contentShape(Rectangle())
        .task(id: clip.status) {
            guard clip.isReady else { return }
            let playback = try? await PlaybackCache.shared.playback(for: clip.id)
            thumbnail = playback?.thumbnailUrl.flatMap(URL.init(string:))
        }
    }

    private func badge<V: View>(_ content: V) -> some View {
        content
            .font(.caption2.bold())
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(.black.opacity(0.7), in: RoundedRectangle(cornerRadius: 6))
            .padding(6)
    }
}
