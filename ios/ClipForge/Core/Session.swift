import AuthenticationServices
import CryptoKit
import FirebaseAuth
import FirebaseCore
import GoogleSignIn
import Observation
import UIKit

/// Signed-in state, shared through the SwiftUI environment.
@Observable
@MainActor
final class Session {
    enum State { case loading, signedOut, signedIn }

    private(set) var state: State = .loading
    private(set) var profile: Profile?
    var user: User? { Auth.auth().currentUser }

    @ObservationIgnored private var listener: AuthStateDidChangeListenerHandle?
    /// Raw nonce for the Sign in with Apple request in flight.
    @ObservationIgnored private var appleNonce: String?

    init() {
        listener = Auth.auth().addStateDidChangeListener { [weak self] _, user in
            Task { @MainActor in
                guard let self else { return }
                self.state = user == nil ? .signedOut : .signedIn
                if user == nil {
                    self.profile = nil
                } else {
                    await self.refreshProfile()
                }
            }
        }
    }

    /// GET /api/me also creates the profile on first sign-in and tops up
    /// monthly credits, so call it after every sign-in.
    func refreshProfile() async {
        struct Response: Decodable { let profile: Profile }
        if let response: Response = try? await API.shared.get("/api/me") {
            profile = response.profile
        }
    }

    // MARK: Email

    func signIn(email: String, password: String) async throws {
        _ = try await Auth.auth().signIn(withEmail: email.trimmed, password: password)
    }

    func signUp(email: String, password: String) async throws {
        _ = try await Auth.auth().createUser(withEmail: email.trimmed, password: password)
    }

    func resetPassword(email: String) async throws {
        try await Auth.auth().sendPasswordReset(withEmail: email.trimmed)
    }

    // MARK: Apple

    /// Called from SignInWithAppleButton's onRequest. Apple embeds the SHA-256
    /// of the nonce in the identity token; Firebase checks it against the raw
    /// nonce, so a replayed token can't sign in.
    func prepareAppleRequest(_ request: ASAuthorizationAppleIDRequest) {
        let nonce = Self.randomNonce()
        appleNonce = nonce
        request.requestedScopes = [.fullName, .email]
        request.nonce = Self.sha256(nonce)
    }

    func completeApple(_ result: Result<ASAuthorization, Error>) async throws {
        switch result {
        case .failure(let error):
            if (error as? ASAuthorizationError)?.code == .canceled { return }
            throw error
        case .success(let authorization):
            guard
                let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
                let tokenData = credential.identityToken,
                let idToken = String(data: tokenData, encoding: .utf8),
                let nonce = appleNonce
            else { throw SignInError.missingToken("Apple") }
            let firebaseCredential = OAuthProvider.appleCredential(
                withIDToken: idToken, rawNonce: nonce, fullName: credential.fullName
            )
            _ = try await Auth.auth().signIn(with: firebaseCredential)
        }
    }

    // MARK: Google

    func signInWithGoogle() async throws {
        guard let clientID = FirebaseApp.app()?.options.clientID else {
            throw SignInError.notConfigured
        }
        guard let presenter = UIApplication.shared.topViewController else { return }
        GIDSignIn.sharedInstance.configuration = GIDConfiguration(clientID: clientID)
        let result: GIDSignInResult
        do {
            result = try await GIDSignIn.sharedInstance.signIn(withPresenting: presenter)
        } catch {
            if let signInError = error as? GIDSignInError, signInError.code == .canceled { return }
            throw error
        }
        guard let idToken = result.user.idToken?.tokenString else {
            throw SignInError.missingToken("Google")
        }
        let credential = GoogleAuthProvider.credential(
            withIDToken: idToken, accessToken: result.user.accessToken.tokenString
        )
        _ = try await Auth.auth().signIn(with: credential)
    }

    // MARK: Sign out / delete

    func signOut() {
        GIDSignIn.sharedInstance.signOut()
        try? Auth.auth().signOut()
    }

    /// Deletes every project, clip and connected account server-side, then
    /// the Firebase account itself.
    func deleteAccount() async throws {
        try await API.shared.perform("/api/me", method: "DELETE", body: ["confirm": "DELETE"])
        signOut()
    }

    // MARK: Helpers

    private static func randomNonce(length: Int = 32) -> String {
        let charset = Array("0123456789ABCDEFGHIJKLMNOPQRSTUVXYZabcdefghijklmnopqrstuvwxyz-._")
        var bytes = [UInt8](repeating: 0, count: length)
        _ = SecRandomCopyBytes(kSecRandomDefault, length, &bytes)
        return String(bytes.map { charset[Int($0) % charset.count] })
    }

    private static func sha256(_ input: String) -> String {
        SHA256.hash(data: Data(input.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}

enum SignInError: LocalizedError {
    case missingToken(String)
    case notConfigured

    var errorDescription: String? {
        switch self {
        case .missingToken(let provider): return "\(provider) didn't return a sign-in token. Try again."
        case .notConfigured: return "Google sign-in isn't configured. Add GoogleService-Info.plist to the project."
        }
    }
}

/// Firebase error codes → something a person can act on.
func friendlyAuthError(_ error: Error) -> String {
    let nsError = error as NSError
    // "FIRAuthErrorDomain" is stable across Firebase versions; the Swift
    // constant for it has moved between releases.
    guard nsError.domain == "FIRAuthErrorDomain", let code = AuthErrorCode(rawValue: nsError.code) else {
        return error.localizedDescription
    }
    switch code {
    case .wrongPassword, .userNotFound, .invalidCredential: return "Wrong email or password."
    case .emailAlreadyInUse: return "That email already has an account. Log in instead."
    case .weakPassword: return "Use at least 6 characters for your password."
    case .invalidEmail: return "That email address doesn't look right."
    case .tooManyRequests: return "Too many attempts. Wait a minute and try again."
    case .networkError: return "No connection. Check your internet and try again."
    case .accountExistsWithDifferentCredential: return "This email is already linked to a different sign-in method."
    default: return error.localizedDescription
    }
}

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}

extension UIApplication {
    /// The view controller to present system sheets (Google sign-in, share) from.
    var topViewController: UIViewController? {
        let scene = connectedScenes.first { $0.activationState == .foregroundActive } as? UIWindowScene
        var top = scene?.windows.first { $0.isKeyWindow }?.rootViewController
        while let presented = top?.presentedViewController { top = presented }
        return top
    }
}
