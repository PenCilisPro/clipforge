import FirebaseCore
import GoogleSignIn
import SwiftUI

@main
struct ClipForgeApp: App {
    @State private var session: Session

    init() {
        // Reads GoogleService-Info.plist from the bundle.
        FirebaseApp.configure()
        _session = State(initialValue: Session())
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(session)
                .tint(Color.brand)
                .preferredColorScheme(.dark)
                .onOpenURL { url in
                    _ = GIDSignIn.sharedInstance.handle(url)
                }
        }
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
            AccountView()
                .tabItem { Label("Account", systemImage: "person.crop.circle") }
                .tag(2)
            if session.profile?.isAdmin == true {
                AdminView()
                    .tabItem { Label("Admin", systemImage: "shield.lefthalf.filled") }
                    .tag(3)
            }
        }
    }
}
