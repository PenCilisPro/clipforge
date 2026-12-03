import FirebaseCore
import GoogleSignIn
import Observation
import SwiftUI
import UIKit

@main
struct ClipForgeApp: App {
    @State private var session: Session?
    private let missingSettings: [String]

    init() {
        let missing = AppSetup.missingSettings()
        missingSettings = missing
        // Firebase aborts the app on launch if GOOGLE_APP_ID is invalid, so
        // only configure it once Config.xcconfig has been filled in.
        if missing.isEmpty {
            FirebaseApp.configure(options: AppSetup.firebaseOptions())
            _session = State(initialValue: Session())
        }
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if let session {
                    RootView().environment(session)
                } else {
                    SetupNeededView(missing: missingSettings)
                }
            }
            .tint(Color.brand)
            .preferredColorScheme(.dark)
            .onOpenURL { url in
                _ = GIDSignIn.sharedInstance.handle(url)
            }
        }
    }
}

/// Settings come from Config.xcconfig via Info.plist.
enum AppSetup {
    private static func value(_ key: String) -> String {
        (Bundle.main.object(forInfoDictionaryKey: key) as? String ?? "").trimmingCharacters(in: .whitespaces)
    }

    private static func isFilled(_ s: String) -> Bool {
        !s.isEmpty && !s.contains("REPLACE_ME") && !s.contains("example.com")
    }

    /// Names of Config.xcconfig settings that are still placeholders.
    static func missingSettings() -> [String] {
        var missing: [String] = []
        if !isFilled(value("ClipForgeAPIURL")) { missing.append("CLIPFORGE_API_URL") }
        if !isFilled(value("FirebaseAPIKey")) { missing.append("FIREBASE_API_KEY") }
        let appID = value("FirebaseGoogleAppID")
        if !isFilled(appID) || appID.range(of: "^1:[0-9]+:ios:[0-9a-f]+$", options: .regularExpression) == nil {
            missing.append("FIREBASE_GOOGLE_APP_ID (looks like 1:1234567890:ios:abc123)")
        }
        if !isFilled(value("FirebaseGCMSenderID")) { missing.append("FIREBASE_GCM_SENDER_ID") }
        if !isFilled(value("FirebaseProjectID")) { missing.append("FIREBASE_PROJECT_ID") }
        return missing
    }

    static func firebaseOptions() -> FirebaseOptions {
        let options = FirebaseOptions(googleAppID: value("FirebaseGoogleAppID"), gcmSenderID: value("FirebaseGCMSenderID"))
        options.apiKey = value("FirebaseAPIKey")
        options.projectID = value("FirebaseProjectID")
        options.bundleID = Bundle.main.bundleIdentifier ?? "app.clipforge.ios"
        let clientID = value("GoogleClientID")
        if isFilled(clientID) { options.clientID = clientID }
        return options
    }
}

/// Shown instead of crashing when Config.xcconfig hasn't been filled in.
struct SetupNeededView: View {
    let missing: [String]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Image(systemName: "wrench.and.screwdriver.fill")
                    .font(.largeTitle)
                    .foregroundStyle(Color.brand)
                Text("Finish setting up ClipForge").font(.title.bold())
                Text("Open Config.xcconfig in Xcode, fill in these values from GoogleService-Info.plist and your website config, then run again:")
                    .foregroundStyle(.secondary)
                ForEach(missing, id: \.self) { name in
                    Label(name, systemImage: "xmark.circle.fill")
                        .font(.callout.monospaced())
                        .foregroundStyle(.red)
                }
            }
            .padding(24)
            .padding(.top, 40)
        }
        .background(Color.appBackground)
    }
}

struct RootView: View {
    @Environment(Session.self) private var session

    var body: some View {
        ZStack {
            Color.appBackground.ignoresSafeArea()
            switch session.state {
            case .loading:
                ProgressView()
            case .signedOut:
                SignInView()
                    .transition(.opacity)
            case .signedIn:
                MainTabView()
                    .transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.25), value: session.state)
    }
}

enum AppTab: Hashable {
    case home, calendar, create, assistant, account
}

/// Lets full-screen flows (the clip editor) hide the custom tab bar.
@Observable
@MainActor
final class TabChrome {
    var hiddenBy: Set<String> = []
    var isHidden: Bool { !hiddenBy.isEmpty }
}

/// The app shell. Not a TabView: the system tab bar can't make one item
/// bigger, so this keeps each tab alive in a ZStack (state survives switching,
/// like TabView) under a custom glass bar with a raised Create button.
struct MainTabView: View {
    @State private var tab: AppTab = .home
    @State private var visited: Set<AppTab> = [.home]
    @State private var chrome = TabChrome()
    @State private var keyboardUp = false
    /// Set by Create; Home pushes the new project's page.
    @State private var newProjectId: String?

    var body: some View {
        ZStack {
            page(.home) {
                HomeView(onCreate: { select(.create) }, openProjectId: $newProjectId)
            }
            page(.calendar) { CalendarView() }
            page(.create) {
                CreateView(onCreated: { id in
                    newProjectId = id
                    select(.home)
                })
            }
            page(.assistant) { AssistantView() }
            page(.account) { AccountView() }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if !chrome.isHidden && !keyboardUp {
                GlassTabBar(selection: tab, onSelect: select)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.snappy(duration: 0.25), value: chrome.isHidden)
        .animation(.snappy(duration: 0.2), value: keyboardUp)
        .environment(chrome)
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in
            keyboardUp = true
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            keyboardUp = false
        }
    }

    /// A tab is built the first time it's opened, then kept alive.
    @ViewBuilder
    private func page<Content: View>(_ t: AppTab, @ViewBuilder content: () -> Content) -> some View {
        if visited.contains(t) {
            content()
                .opacity(tab == t ? 1 : 0)
                .allowsHitTesting(tab == t)
                .accessibilityHidden(tab != t)
        }
    }

    private func select(_ t: AppTab) {
        if t != tab { UISelectionFeedbackGenerator().selectionChanged() }
        visited.insert(t)
        tab = t
    }
}

/// Glass bar: four tabs and a larger raised Create button in the middle.
struct GlassTabBar: View {
    let selection: AppTab
    let onSelect: (AppTab) -> Void

    var body: some View {
        HStack(spacing: 0) {
            item(.home, "Home", "house", "house.fill")
            item(.calendar, "Calendar", "calendar", "calendar")
            createButton
            item(.assistant, "Assistant", "sparkles", "sparkles")
            item(.account, "Account", "person.crop.circle", "person.crop.circle.fill")
        }
        .padding(.horizontal, 8)
        .frame(height: 64)
        .glassCard(cornerRadius: 32, padding: 0)
        .padding(.horizontal, 16)
        .padding(.top, 14)       // room for the raised Create button
        .padding(.bottom, 4)
    }

    private func item(_ t: AppTab, _ title: String, _ icon: String, _ selectedIcon: String) -> some View {
        let on: Bool = selection == t
        return Button { onSelect(t) } label: {
            VStack(spacing: 3) {
                Image(systemName: on ? selectedIcon : icon)
                    .font(.system(size: 20, weight: on ? .semibold : .regular))
                Text(title).font(.system(size: 10, weight: .semibold))
            }
            .foregroundStyle(on ? Color.brand : Color.white.opacity(0.7))
            .frame(maxWidth: .infinity, minHeight: 56)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private var createButton: some View {
        let on: Bool = selection == .create
        return Button { onSelect(.create) } label: {
            Image(systemName: "plus")
                .font(.system(size: 28, weight: .bold))
                .foregroundStyle(.white)
                .frame(width: 68, height: 68)
                .glassOrb(tint: .brand)
                .overlay(Circle().strokeBorder(Color.white.opacity(on ? 0.9 : 0), lineWidth: 2))
                .shadow(color: Color.brand.opacity(0.55), radius: 14, y: 6)
                .offset(y: -14)
        }
        .buttonStyle(.plain)
        .frame(width: 80)
        .accessibilityLabel("Create")
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}
