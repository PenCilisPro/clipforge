import SwiftUI

/// Pushed screens, shared by every tab's NavigationStack.
enum Route: Hashable {
    case project(String)
    case editor(clipId: String, projectId: String)
}

extension View {
    func appDestinations() -> some View {
        navigationDestination(for: Route.self) { route in
            switch route {
            case .project(let id): ProjectDetailView(projectId: id)
            case .editor(let clipId, let projectId): ClipEditorView(clipId: clipId, projectId: projectId)
            }
        }
    }
}

struct HomeView: View {
    let onCreate: () -> Void
    @Binding var openProjectId: String?

    @State private var path = NavigationPath()
    @State private var projects: [ProjectSummary] = []
    @State private var loaded = false
    @State private var error: String?
    @State private var query = ""

    private var filtered: [ProjectSummary] {
        let q = query.trimmed.lowercased()
        guard !q.isEmpty else { return projects }
        return projects.filter { $0.displayTitle.lowercased().contains(q) }
    }

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                LazyVStack(spacing: 22) {
                    ForEach(filtered) { project in
                        NavigationLink(value: Route.project(project.id)) {
                            ProjectCard(project: project)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
            }
            .overlay { emptyState }
            .background(Color.appBackground)
            .navigationTitle("ClipForge")
            .searchable(text: $query, prompt: "Search projects")
            .refreshable { await load() }
            .task { await pollWhileBusy() }
            .appDestinations()
        }
        .onChange(of: openProjectId) { _, id in
            guard let id else { return }
            path.append(Route.project(id))
            openProjectId = nil
        }
    }

    @ViewBuilder private var emptyState: some View {
        if !loaded {
            ProgressView().padding(.top, 120)
        } else if let error, projects.isEmpty {
            ContentUnavailableView {
                Label("Couldn't load your projects", systemImage: "wifi.exclamationmark")
            } description: {
                Text(error)
            } actions: {
                Button("Try again") { Task { await load() } }
            }
        } else if projects.isEmpty {
            ContentUnavailableView {
                Label("Make your first clips", systemImage: "sparkles")
            } description: {
                Text("Paste a YouTube link or pick a video. ClipForge finds the best moments and adds captions.")
            } actions: {
                Button("New project", action: onCreate).buttonStyle(.borderedProminent)
            }
        } else if filtered.isEmpty {
            ContentUnavailableView.search(text: query)
        }
    }

    private func load() async {
        struct Response: Decodable { let projects: [ProjectSummary] }
        do {
            let response: Response = try await API.shared.get("/api/projects")
            projects = response.projects
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
        loaded = true
    }

    /// Load now, then keep refreshing every 6 s while anything is processing.
    /// The task is cancelled when the tab disappears.
    private func pollWhileBusy() async {
        await load()
        while !Task.isCancelled {
            try? await Task.sleep(for: .seconds(projects.contains(where: \.isBusy) ? 6 : 30))
            if Task.isCancelled { break }
            await load()
        }
    }
}

struct ProjectCard: View {
    let project: ProjectSummary

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            cover
            Text(project.displayTitle)
                .font(.headline)
                .lineLimit(2)
                .multilineTextAlignment(.leading)
            HStack(spacing: 8) {
                if project.status != "done" { ProjectStatusPill(status: project.status, jobs: []) }
                Text(meta).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
            }
        }
        .contentShape(Rectangle())
    }

    private var meta: String {
        var parts: [String] = []
        if project.status == "done" && project.projectMode != "transcript" {
            parts.append("\(project.clipCount) clip\(project.clipCount == 1 ? "" : "s")")
        }
        let length = Format.duration(project.durationSeconds)
        if !length.isEmpty { parts.append(length) }
        parts.append(Format.ago(project.createdAt))
        return parts.filter { !$0.isEmpty }.joined(separator: " · ")
    }

    private var cover: some View {
        ZStack {
            Color.surface
            if let urlString = project.cover?.thumbnailUrl, let url = URL(string: urlString) {
                // Clips are 9:16; blur-fill the 16:9 frame behind a centered crop.
                AsyncImage(url: url) { image in
                    ZStack {
                        image.resizable().scaledToFill().blur(radius: 30).clipped()
                        image.resizable().scaledToFit()
                    }
                } placeholder: {
                    Color.surface
                }
            } else {
                Image(systemName: project.sourceType == "url" ? "link" : "film")
                    .font(.title)
                    .foregroundStyle(.tertiary)
            }
        }
        .aspectRatio(16 / 9, contentMode: .fit)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(alignment: .bottomTrailing) {
            if let score = project.cover?.score {
                Label("\(Int(score))", systemImage: "flame.fill")
                    .font(.caption.bold())
                    .padding(.horizontal, 6)
                    .padding(.vertical, 3)
                    .background(.black.opacity(0.7), in: RoundedRectangle(cornerRadius: 6))
                    .padding(8)
            }
        }
    }
}

/// "Queued" / "Transcribing" / "Rendering clips" / "Ready" / "Failed".
struct ProjectStatusPill: View {
    let status: String
    let jobs: [Job]

    var body: some View {
        switch status {
        case "failed": StatusPill(label: "Failed", tint: .red)
        case "done": StatusPill(label: "Ready", tint: .success)
        case "pending": StatusPill(label: "Queued", tint: .secondary, spinning: true)
        default: StatusPill(label: stageLabel, tint: .brand, spinning: true)
        }
    }

    private var stageLabel: String {
        switch jobs.first(where: { $0.status == "active" })?.jobType {
        case "download": return "Downloading"
        case "transcribe": return "Transcribing"
        case "analyze": return "Finding moments"
        case "render": return "Rendering clips"
        default: return "Processing"
        }
    }
}
