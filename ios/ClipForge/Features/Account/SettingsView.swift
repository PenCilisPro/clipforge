import FirebaseAuth
import SwiftUI

/// Account settings (the website's Settings page): display name, avatar URL,
/// and password for email accounts.
struct SettingsView: View {
    @Environment(Session.self) private var session
    @State private var displayName = ""
    @State private var avatarURL = ""
    @State private var password = ""
    @State private var confirm = ""
    @State private var savingProfile = false
    @State private var savingPassword = false
    @State private var alert: AlertMessage?
    @State private var saved: String?
    @State private var didLoad = false

    /// Apple/Google accounts have no ClipForge password to change.
    private var hasPassword: Bool {
        Auth.auth().currentUser?.providerData.contains { $0.providerID == "password" } ?? false
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                profileCard
                if hasPassword { passwordCard }
            }
            .padding(16)
        }
        .glassBackdrop()
        .navigationTitle("Settings")
        .onAppear {
            guard !didLoad else { return }
            didLoad = true
            displayName = session.profile?.displayName ?? ""
            avatarURL = session.profile?.avatarUrl ?? ""
        }
        .alert(saved ?? "", isPresented: Binding(get: { saved != nil }, set: { if !$0 { saved = nil } })) {
            Button("OK", role: .cancel) {}
        }
        .errorAlert($alert)
    }

    private var profileCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            GlassSectionTitle(text: "Profile")
            HStack(spacing: 14) {
                AsyncImage(url: URL(string: avatarURL.trimmed)) { image in
                    image.resizable().scaledToFill()
                } placeholder: {
                    Text(String((displayName.nilIfBlank ?? session.user?.email ?? "?").prefix(1)).uppercased())
                        .font(.title2.bold()).foregroundStyle(.white)
                }
                .frame(width: 56, height: 56)
                .background(Color.brand)
                .clipShape(Circle())
                VStack(alignment: .leading, spacing: 2) {
                    Text(displayName.nilIfBlank ?? "No name yet").font(.headline)
                    Text(session.user?.email ?? "").font(.caption).foregroundStyle(.secondary)
                }
            }
            input("Display name", text: $displayName)
                .textContentType(.name)
            input("Avatar image URL (https://…)", text: $avatarURL)
                .keyboardType(.URL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            Button(action: saveProfile) {
                Group { if savingProfile { ProgressView() } else { Text("Save profile") } }
                    .frame(maxWidth: .infinity)
            }
            .glassButton(prominent: true)
            .disabled(savingProfile)
        }
        .glassCard(cornerRadius: 22)
    }

    private var passwordCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            GlassSectionTitle(text: "Password")
            SecureField("New password (8+ characters)", text: $password)
                .textContentType(.newPassword)
                .padding(.horizontal, 12).frame(height: 44)
                .background(Color.black.opacity(0.25), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            SecureField("Confirm new password", text: $confirm)
                .textContentType(.newPassword)
                .padding(.horizontal, 12).frame(height: 44)
                .background(Color.black.opacity(0.25), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            Button(action: changePassword) {
                Group { if savingPassword { ProgressView() } else { Text("Update password") } }
                    .frame(maxWidth: .infinity)
            }
            .glassButton()
            .disabled(savingPassword || password.isEmpty)
        }
        .glassCard(cornerRadius: 22)
    }

    private func input(_ placeholder: String, text: Binding<String>) -> some View {
        TextField(placeholder, text: text)
            .padding(.horizontal, 12)
            .frame(height: 44)
            .background(Color.black.opacity(0.25), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private func saveProfile() {
        let url = avatarURL.trimmed
        if !url.isEmpty, URL(string: url)?.scheme?.lowercased() != "https" {
            alert = AlertMessage(title: "Invalid avatar URL", message: "Avatar URL must be a valid https:// link.")
            return
        }
        savingProfile = true
        Task {
            do {
                try await API.shared.perform("/api/me", method: "PATCH", body: [
                    "display_name": displayName.trimmed,
                    "avatar_url": url,
                ])
                await session.refreshProfile()
                saved = "Profile updated"
            } catch {
                alert = AlertMessage("Couldn't update your profile", error)
            }
            savingProfile = false
        }
    }

    private func changePassword() {
        guard password.count >= 8 else {
            alert = AlertMessage(title: "Too short", message: "Password must be at least 8 characters.")
            return
        }
        guard password == confirm else {
            alert = AlertMessage(title: "Passwords don't match", message: "Type the same password twice.")
            return
        }
        guard let user = Auth.auth().currentUser else { return }
        savingPassword = true
        Task {
            do {
                try await user.updatePassword(to: password)
                password = ""
                confirm = ""
                saved = "Password updated"
            } catch {
                let code = AuthErrorCode(rawValue: (error as NSError).code)
                if code == .requiresRecentLogin {
                    alert = AlertMessage(title: "Sign in again first",
                                         message: "For security, sign out and back in, then change your password.")
                } else {
                    alert = AlertMessage("Couldn't update your password", error)
                }
            }
            savingPassword = false
        }
    }
}
