import FirebaseCore
import GoogleSignIn
import SwiftUI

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

struct MainTabView: View {
    @Environment(Session.self) private var session
    @State private var tab = 0
    /// Set by Create; Home pushes the new project's page.
    @State private var newProjectId: String?

    var body: some View {
        TabView(selection: $tab) {
            HomeView(onCreate: { tab = 1 }, openProjectId: $newProjectId)
                .tabItem { Label("Home", systemImage: "house") }
                .tag(0)
            CreateView(onCreated: { id in
                newProjectId = id
                tab = 0
            })
                .tabItem { Label("Create", systemImage: "plus.circle") }
                .tag(1)
            CalendarView()
                .tabItem { Label("Calendar", systemImage: "calendar") }
                .tag(2)
            AssistantView()
                .tabItem { Label("Assistant", systemImage: "sparkles") }
                .tag(3)
            AccountView()
                .tabItem { Label("Account", systemImage: "person.crop.circle") }
                .tag(4)
        }
    }
}
