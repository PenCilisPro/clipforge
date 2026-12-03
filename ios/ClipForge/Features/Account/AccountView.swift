import SwiftUI

struct AccountView: View {
    @Environment(Session.self) private var session
    @State private var confirmDelete = false
    @State private var deleting = false
    @State private var alert: AlertMessage?
    @State private var feedbackOpen = false
    @State private var adminOpen = false

    private var name: String {
        session.profile?.displayName?.nilIfBlank
            ?? session.user?.displayName?.nilIfBlank
            ?? session.user?.email?.components(separatedBy: "@").first
            ?? "You"
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack(spacing: 14) {
                        Text(String(name.prefix(1)).uppercased())
                            .font(.title2.bold())
                            .foregroundStyle(.white)
                            .frame(width: 56, height: 56)
                            .background(Color.brand, in: Circle())
                        VStack(alignment: .leading, spacing: 2) {
                            Text(name).font(.title3.bold()).lineLimit(1)
                            Text(session.user?.email ?? "Signed in with Apple")
                                .font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                        }
                    }
                    .padding(.vertical, 4)
                }

                Section {
                    NavigationLink { BillingView() } label: {
                        HStack {
                            Label("Plan & billing", systemImage: "creditcard")
                            Spacer()
                            Text("\(session.profile?.planLabel ?? "–") · \(session.profile.map { String(Int($0.creditsRemaining)) } ?? "–") credits")
                                .foregroundStyle(.secondary)
                        }
                    }
                    NavigationLink { UpgradeRequestView() } label: {
                        Label("Request a free upgrade", systemImage: "gift")
                    }
                }

                Section("Publishing") {
                    NavigationLink { ConnectionsView() } label: {
                        Label("Connections", systemImage: "link")
                    }
                    NavigationLink { AnalyticsView() } label: {
                        Label("Analytics", systemImage: "chart.bar.xaxis")
                    }
                }

                Section {
                    NavigationLink { SettingsView() } label: {
                        Label("Settings", systemImage: "gearshape")
                    }
                    if session.profile?.isAdmin == true {
                        Button { adminOpen = true } label: {
                            Label("Admin", systemImage: "shield.lefthalf.filled")
                        }
                    }
                    Button { feedbackOpen = true } label: { Label("Send feedback", systemImage: "bubble.left") }
                    if let url = URL(string: AppConfig.webURL + "/terms") {
                        Link(destination: url) { Label("Terms of Service", systemImage: "doc.text") }
                    }
                    if let url = URL(string: AppConfig.webURL + "/privacy") {
                        Link(destination: url) { Label("Privacy Policy", systemImage: "hand.raised") }
                    }
                }

                Section {
                    Button { session.signOut() } label: {
                        Label("Sign out", systemImage: "rectangle.portrait.and.arrow.right")
                    }
                    Button(role: .destructive) { confirmDelete = true } label: {
                        if deleting {
                            ProgressView()
                        } else {
                            Label("Delete account", systemImage: "trash")
                        }
                    }
                    .disabled(deleting)
                }

                Section {
                    Text("ClipForge \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")")
                        .font(.footnote).foregroundStyle(.tertiary)
                        .frame(maxWidth: .infinity)
                        .listRowBackground(Color.clear)
                }
            }
            .tint(Color.primary)
            .scrollContentBackground(.hidden)
            .glassBackdrop()
            .navigationTitle("Account")
            .refreshable { await session.refreshProfile() }
            .confirmationDialog("Delete your account?", isPresented: $confirmDelete, titleVisibility: .visible) {
                Button("Delete account", role: .destructive, action: deleteAccount)
            } message: {
                Text("This permanently deletes every project, clip and connected account. It can't be undone.")
            }
            .sheet(isPresented: $feedbackOpen) { FeedbackView() }
            .sheet(isPresented: $adminOpen) { AdminView() }
            .errorAlert($alert)
        }
    }

    private func deleteAccount() {
        deleting = true
        Task {
            do {
                try await session.deleteAccount()
            } catch {
                alert = AlertMessage("Couldn't delete your account", error)
            }
            deleting = false
        }
    }
}

/// POST /api/feedback. The website has the same form.
struct FeedbackView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var category = "general"
    @State private var rating = 0
    @State private var message = ""
    @State private var sending = false
    @State private var alert: AlertMessage?
    @State private var history: [FeedbackRow] = []

    private static let categories = [("general", "General"), ("bug_report", "Bug"), ("feature_request", "Feature idea"), ("billing", "Billing")]

    var body: some View {
        NavigationStack {
            Form {
                Picker("Type", selection: $category) {
                    ForEach(Self.categories, id: \.0) { item in Text(item.1).tag(item.0) }
                }
                Section("How's ClipForge?") {
                    HStack {
                        ForEach(1...5, id: \.self) { star in
                            Image(systemName: star <= rating ? "star.fill" : "star")
                                .foregroundStyle(star <= rating ? Color.brand : Color.secondary)
                                .font(.title2)
                                .onTapGesture { rating = star }
                        }
                    }
                }
                Section("Message") {
                    TextEditor(text: $message).frame(minHeight: 140)
                }
                if !history.isEmpty {
                    Section("Your previous feedback") {
                        ForEach(history) { row in feedbackRow(row) }
                    }
                }
            }
            .task { await loadHistory() }
            .navigationTitle("Feedback")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    if sending { ProgressView() } else {
                        Button("Send", action: send).disabled(message.trimmed.count < 3)
                    }
                }
            }
            .errorAlert($alert)
        }
    }

    private func feedbackRow(_ row: FeedbackRow) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                StatusPill(label: row.categoryLabel, tint: .secondary)
                if let rating = row.rating {
                    Text(String(repeating: "★", count: max(0, min(5, rating))))
                        .font(.caption).foregroundStyle(Color.brand)
                }
                Spacer()
                if let at = row.createdAt {
                    Text(at.shortDateTime).font(.caption2).foregroundStyle(.secondary)
                }
            }
            Text(row.message).font(.subheadline)
            if let reply = row.adminReply?.nilIfBlank {
                VStack(alignment: .leading, spacing: 4) {
                    Label("Reply from the team", systemImage: "arrowshape.turn.up.left.fill")
                        .font(.caption.weight(.semibold)).foregroundStyle(Color.brand)
                    Text(reply).font(.subheadline)
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.brandSoft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            }
        }
        .padding(.vertical, 4)
    }

    private func loadHistory() async {
        struct Response: Decodable { let feedback: [FeedbackRow] }
        if let response: Response = try? await API.shared.get("/api/feedback") {
            history = response.feedback
        }
    }

    private func send() {
        sending = true
        Task {
            do {
                var body: [String: Any] = ["message": message.trimmed, "category": category]
                if rating > 0 { body["rating"] = rating }
                try await API.shared.perform("/api/feedback", body: body)
                dismiss()
            } catch {
                alert = AlertMessage("Couldn't send feedback", error)
            }
            sending = false
        }
    }
}
