import SwiftUI

struct AccountView: View {
    @Environment(Session.self) private var session
    @State private var confirmDelete = false
    @State private var deleting = false
    @State private var alert: AlertMessage?
    @State private var feedbackOpen = false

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
                    LabeledContent("Plan", value: session.profile?.planLabel ?? "–")
                    LabeledContent("Credits left", value: session.profile.map { String(Int($0.creditsRemaining)) } ?? "–")
                } footer: {
                    Text("Plans and credits are managed on the ClipForge website.")
                }

                Section {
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
            .navigationTitle("Account")
            .refreshable { await session.refreshProfile() }
            .confirmationDialog("Delete your account?", isPresented: $confirmDelete, titleVisibility: .visible) {
                Button("Delete account", role: .destructive, action: deleteAccount)
            } message: {
                Text("This permanently deletes every project, clip and connected account. It can't be undone.")
            }
            .sheet(isPresented: $feedbackOpen) { FeedbackView() }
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
            }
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
