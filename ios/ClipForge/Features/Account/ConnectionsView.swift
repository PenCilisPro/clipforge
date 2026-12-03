import AuthenticationServices
import SwiftUI

/// Social connections (the website's Connections page). Connecting runs the
/// platform's OAuth in a system web sheet; the backend sends it back to
/// clipforge://connections when started with ?return=app.
struct ConnectionsView: View {
    @Environment(\.webAuthenticationSession) private var webAuth
    @State private var connections: [SocialConnection] = []
    @State private var loaded = false
    @State private var connecting: Platform?
    @State private var disconnecting: String?
    @State private var confirm: (connection: SocialConnection, platform: Platform)?
    @State private var alert: AlertMessage?
    @State private var toast: String?

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                Text("Connect your accounts once to enable auto-publishing. Tokens are encrypted at rest.")
                    .font(.subheadline).foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 4)
                ForEach(Platform.allCases) { platform in card(platform) }
            }
            .padding(16)
        }
        .glassBackdrop()
        .navigationTitle("Connections")
        .refreshable { await load() }
        .task { await load() }
        .overlay(alignment: .top) { toastView }
        .confirmationDialog(
            "Disconnect \(confirm?.platform.label ?? "account")?",
            isPresented: Binding(get: { confirm != nil }, set: { if !$0 { confirm = nil } }),
            titleVisibility: .visible
        ) {
            Button("Disconnect", role: .destructive) {
                if let c = confirm { disconnect(c.connection, c.platform) }
            }
        } message: {
            Text("Scheduled posts for it will no longer publish.")
        }
        .errorAlert($alert)
    }

    private func card(_ platform: Platform) -> some View {
        let mine: [SocialConnection] = connections.filter { $0.platform == platform.rawValue }
        return VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                GlassIcon(systemName: platform.icon, tint: platform.tint)
                VStack(alignment: .leading, spacing: 2) {
                    Text(platform.label).font(.headline)
                    Text(platform.blurb).font(.caption).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                if !mine.isEmpty {
                    StatusPill(label: mine.count > 1 ? "\(mine.count) channels" : "Connected", tint: .success)
                }
            }
            ForEach(mine) { connection in
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(connection.handle).font(.subheadline.weight(.semibold))
                        if let at = connection.connectedAt {
                            Text("Connected \(at.shortDateTime)").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    Spacer()
                    if disconnecting == connection.id {
                        ProgressView()
                    } else {
                        Button(role: .destructive) { confirm = (connection, platform) } label: {
                            Image(systemName: "trash")
                        }
                        .glassButton()
                        .controlSize(.small)
                        .disabled(disconnecting != nil)
                        .accessibilityLabel("Disconnect \(connection.handle)")
                    }
                }
                .padding(10)
                .background(Color.black.opacity(0.2), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            HStack {
                Text(mine.isEmpty ? "Not connected yet" : "\(mine.count) channel\(mine.count > 1 ? "s" : "") connected")
                    .font(.footnote).foregroundStyle(.secondary)
                Spacer()
                Button { connect(platform) } label: {
                    if connecting == platform {
                        ProgressView()
                    } else {
                        Label(mine.isEmpty ? "Connect" : "Add channel", systemImage: mine.isEmpty ? "link" : "plus")
                    }
                }
                .glassButton(prominent: mine.isEmpty)
                .controlSize(.small)
                .disabled(connecting != nil)
            }
        }
        .glassCard()
    }

    @ViewBuilder private var toastView: some View {
        if let toast {
            Text(toast)
                .font(.subheadline.weight(.semibold))
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .glassCapsule(tint: .success)
                .padding(.top, 8)
                .transition(.move(edge: .top).combined(with: .opacity))
        }
    }

    // MARK: Actions

    private func load() async {
        struct Response: Decodable { let connections: [SocialConnection] }
        do {
            let response: Response = try await API.shared.get("/api/social/connections")
            connections = response.connections.sorted { ($0.connectedAt ?? .distantPast) < ($1.connectedAt ?? .distantPast) }
        } catch {
            if !loaded { alert = AlertMessage("Couldn't load connections", error) }
        }
        loaded = true
    }

    private func connect(_ platform: Platform) {
        connecting = platform
        Task {
            defer { connecting = nil }
            do {
                struct Response: Decodable { let authorizeUrl: String }
                let response: Response = try await API.shared.get("/api/social/\(platform.rawValue)/connect?return=app")
                guard let url = URL(string: response.authorizeUrl) else { throw APIError.badResponse }
                let callback = try await webAuth.authenticate(using: url, callbackURLScheme: "clipforge")
                let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
                let status = items.first(where: { $0.name == "status" })?.value
                if status == "connected" {
                    UINotificationFeedbackGenerator().notificationOccurred(.success)
                    show("\(platform.shortLabel) connected")
                } else {
                    alert = AlertMessage(title: "Couldn't connect \(platform.shortLabel)",
                                         message: "The platform didn't finish signing in. Try again.")
                }
                await load()
            } catch let error as ASWebAuthenticationSessionError where error.code == .canceledLogin {
                await load()   // they may have finished before closing the sheet
            } catch {
                alert = AlertMessage("Couldn't connect \(platform.shortLabel)", error)
            }
        }
    }

    private func disconnect(_ connection: SocialConnection, _ platform: Platform) {
        disconnecting = connection.id
        Task {
            do {
                try await API.shared.perform("/api/social/connections/\(connection.id)", method: "DELETE")
                show("\(platform.shortLabel) disconnected")
                await load()
            } catch {
                alert = AlertMessage("Couldn't disconnect", error)
            }
            disconnecting = nil
        }
    }

    private func show(_ message: String) {
        withAnimation { toast = message }
        Task {
            try? await Task.sleep(for: .seconds(2.5))
            withAnimation { toast = nil }
        }
    }
}
