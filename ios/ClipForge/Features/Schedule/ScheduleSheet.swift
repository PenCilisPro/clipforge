import SwiftUI

/// Schedule a clip to a connected account (POST /api/schedule). Opened from a
/// clip (clip preset) or from the calendar (pick a project, then a ready clip).
struct ScheduleSheet: View {
    var clip: Clip?
    var presetDate: Date?
    var onScheduled: () -> Void = {}

    @Environment(\.dismiss) private var dismiss
    @State private var chosenClip: Clip?
    @State private var projects: [ProjectSummary] = []
    @State private var projectId: String = ""
    @State private var projectClips: [Clip] = []
    @State private var loadingClips = false
    @State private var connections: [SocialConnection] = []
    @State private var platform: Platform = .youtube
    @State private var channelId: String = ""
    @State private var date = Date()
    @State private var caption = ""
    @State private var saving = false
    @State private var alert: AlertMessage?

    private var activeClip: Clip? { clip ?? chosenClip }
    private var channels: [SocialConnection] { connections.filter { $0.platform == platform.rawValue } }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    if clip == nil { clipPicker }
                    if let activeClip { clipSummary(activeClip) }
                    platformPicker
                    whenAndCaption
                    Text("Times are in your local time zone. Scheduled uploads need a Pro plan and a connected account.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 4)
                }
                .padding(16)
            }
            .glassBackdrop()
            .navigationTitle("Schedule post")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    if saving { ProgressView() } else {
                        Button("Schedule", action: submit)
                            .fontWeight(.semibold)
                            .disabled(activeClip == nil || channels.isEmpty)
                    }
                }
            }
            .task { await loadInitial() }
            .onChange(of: platform) { _, _ in channelId = "" }
            .onChange(of: projectId) { _, id in Task { await loadClips(projectId: id) } }
            .onChange(of: chosenClip?.id) { _, _ in prefillCaption() }
            .errorAlert($alert)
        }
    }

    // MARK: Sections

    private var clipPicker: some View {
        VStack(alignment: .leading, spacing: 12) {
            GlassSectionTitle(text: "Clip")
            Picker("Project", selection: $projectId) {
                Text("Choose a project").tag("")
                ForEach(projects) { p in Text(p.displayTitle).lineLimit(1).tag(p.id) }
            }
            .pickerStyle(.navigationLink)
            if loadingClips {
                ProgressView().frame(maxWidth: .infinity)
            } else if !projectId.isEmpty && projectClips.isEmpty {
                Text("No finished clips in this project yet. Render one first.")
                    .font(.footnote).foregroundStyle(.secondary)
            } else {
                ForEach(projectClips) { c in
                    Button { chosenClip = c } label: {
                        HStack {
                            Text(c.displayTitle).lineLimit(2).multilineTextAlignment(.leading)
                            Spacer()
                            if chosenClip?.id == c.id {
                                Image(systemName: "checkmark.circle.fill").foregroundStyle(Color.brand)
                            }
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .glassCard()
    }

    private func clipSummary(_ c: Clip) -> some View {
        HStack(spacing: 12) {
            GlassIcon(systemName: "film", size: 36)
            VStack(alignment: .leading, spacing: 2) {
                Text(c.displayTitle).font(.subheadline.weight(.semibold)).lineLimit(2)
                Text(Format.duration(c.duration)).font(.caption).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
        }
        .glassCard(padding: 12)
    }

    private var platformPicker: some View {
        VStack(alignment: .leading, spacing: 12) {
            GlassSectionTitle(text: "Platform")
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(Platform.allCases) { p in
                        Button { platform = p } label: {
                            Label(p.shortLabel, systemImage: p.icon)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(platform == p ? Color.white : Color.primary)
                                .padding(.horizontal, 14)
                                .frame(height: 36)
                                .glassCapsule(tint: platform == p ? Color.brand : nil)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            if channels.isEmpty {
                Label("No \(platform.shortLabel) account connected. Connect one in Account → Connections.",
                      systemImage: "exclamationmark.circle")
                    .font(.footnote).foregroundStyle(.secondary)
            } else if channels.count > 1 {
                Picker("Channel", selection: $channelId) {
                    Text("Default (first connected)").tag("")
                    ForEach(channels) { ch in Text(ch.handle).tag(ch.id) }
                }
            } else if let only = channels.first {
                Text(only.handle).font(.subheadline).foregroundStyle(.secondary)
            }
        }
        .glassCard()
    }

    private var whenAndCaption: some View {
        VStack(alignment: .leading, spacing: 12) {
            GlassSectionTitle(text: "When")
            DatePicker("Publish at", selection: $date, in: Date()..., displayedComponents: [.date, .hourAndMinute])
            GlassSectionTitle(text: "Caption")
            TextField("Caption", text: $caption, axis: .vertical)
                .lineLimit(4...10)
                .padding(12)
                .background(Color.black.opacity(0.25), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            Text("\(caption.count)/4000").font(.caption2).foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, alignment: .trailing)
        }
        .glassCard()
    }

    // MARK: Data

    private func loadInitial() async {
        date = Self.defaultDate(preset: presetDate)
        prefillCaption()
        struct Connections: Decodable { let connections: [SocialConnection] }
        if let response: Connections = try? await API.shared.get("/api/social/connections") {
            connections = response.connections
            if let first = Platform.allCases.first(where: { p in response.connections.contains { $0.platform == p.rawValue } }) {
                platform = first
            }
        }
        if clip == nil {
            struct Projects: Decodable { let projects: [ProjectSummary] }
            if let response: Projects = try? await API.shared.get("/api/projects") {
                projects = response.projects.filter { $0.clipCount > 0 }
            }
        }
    }

    private func loadClips(projectId: String) async {
        chosenClip = nil
        projectClips = []
        guard !projectId.isEmpty else { return }
        loadingClips = true
        struct Response: Decodable { let project: ProjectDetail }
        do {
            let response: Response = try await API.shared.get("/api/projects/\(projectId)")
            projectClips = response.project.sortedClips.filter(\.isReady)
        } catch {
            alert = AlertMessage("Couldn't load clips", error)
        }
        loadingClips = false
    }

    /// Hook (or title) plus hashtags, like the website.
    private func prefillCaption() {
        guard let c = activeClip else { return }
        let lead: String = c.hookText?.nilIfBlank ?? c.title?.nilIfBlank ?? ""
        caption = [lead, c.hashtagLine].filter { !$0.isEmpty }.joined(separator: "\n\n")
    }

    /// The preset day at noon, or the next full hour.
    static func defaultDate(preset: Date?) -> Date {
        let cal = Calendar.current
        if let preset {
            let noon = cal.date(bySettingHour: 12, minute: 0, second: 0, of: preset) ?? preset
            return max(noon, Date().addingTimeInterval(300))
        }
        let next = Date().addingTimeInterval(3600)
        return cal.date(bySetting: .minute, value: 0, of: next) ?? next
    }

    private func submit() {
        guard let c = activeClip else { return }
        guard date > Date() else {
            alert = AlertMessage(title: "Pick a later time", message: "The scheduled time must be in the future.")
            return
        }
        guard caption.count <= 4000 else {
            alert = AlertMessage(title: "Caption too long", message: "Captions can be up to 4,000 characters.")
            return
        }
        saving = true
        Task {
            do {
                var body: [String: Any] = [
                    "clip_id": c.id,
                    "platform": platform.rawValue,
                    "caption_text": caption,
                    "scheduled_time_utc": ISO8601DateFormatter().string(from: date),
                ]
                if !channelId.isEmpty { body["connection_id"] = channelId }
                try await API.shared.perform("/api/schedule", body: body)
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                onScheduled()
                dismiss()
            } catch {
                alert = AlertMessage("Couldn't schedule the post", error)
            }
            saving = false
        }
    }
}
