import AuthenticationServices
import SwiftUI

struct SignInView: View {
    @Environment(Session.self) private var session

    private enum EmailMode { case login, signup }
    @State private var emailMode: EmailMode?
    @State private var email = ""
    @State private var password = ""
    @State private var busy = false
    @State private var alert: AlertMessage?
    @FocusState private var focused: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 32) {
                hero
                actions
                Text("By continuing you agree to the ClipForge Terms of Service and Privacy Policy.")
                    .font(.caption)
                    .foregroundStyle(.tertiary)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
            }
            .padding(24)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Color.appBackground)
        .disabled(busy)
        .errorAlert($alert)
    }

    private var hero: some View {
        VStack(alignment: .leading, spacing: 14) {
            Image(systemName: "bolt.fill")
                .font(.system(size: 30, weight: .bold))
                .foregroundStyle(.white)
                .frame(width: 64, height: 64)
                .background(Color.brand, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                .padding(.bottom, 8)
            Text("Long videos in.\nViral clips out.")
                .font(.system(size: 36, weight: .heavy))
                .tracking(-0.8)
            Text("Drop in a podcast or YouTube link. ClipForge finds the best moments and captions them.")
                .font(.title3)
                .foregroundStyle(.secondary)
        }
        .padding(.top, 48)
    }

    private var actions: some View {
        VStack(spacing: 12) {
            // The sideloaded build (.github/workflows/iphone-files.yml) sets
            // SIDELOAD: a free Apple ID can't sign Sign in with Apple.
            #if !SIDELOAD
            SignInWithAppleButton(.continue) { request in
                session.prepareAppleRequest(request)
            } onCompletion: { result in
                run { try await session.completeApple(result) }
            }
            .signInWithAppleButtonStyle(.white)
            .frame(height: 50)
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            #endif

            Button {
                run { try await session.signInWithGoogle() }
            } label: {
                Label("Continue with Google", systemImage: "g.circle.fill")
                    .font(.headline)
                    .frame(maxWidth: .infinity, minHeight: 50)
            }
            .buttonStyle(.bordered)
            .tint(Color.white)
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))

            if let mode = emailMode {
                emailForm(mode)
            } else {
                Button {
                    emailMode = .login
                    focused = true
                } label: {
                    Label("Continue with email", systemImage: "envelope")
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .tint(Color.primary)
            }
            if busy { ProgressView().padding(.top, 8) }
        }
    }

    private func emailForm(_ mode: EmailMode) -> some View {
        VStack(spacing: 12) {
            TextField("Email", text: $email)
                .textContentType(.emailAddress)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .focused($focused)
                .fieldStyle()
            SecureField("Password", text: $password)
                .textContentType(mode == .signup ? .newPassword : .password)
                .submitLabel(.go)
                .onSubmit(submitEmail)
                .fieldStyle()
            Button(mode == .signup ? "Create account" : "Log in", action: submitEmail)
                .buttonStyle(PrimaryButtonStyle())
                .disabled(email.trimmed.isEmpty || password.isEmpty)
            HStack {
                Button(mode == .signup ? "Have an account? Log in" : "New here? Create an account") {
                    emailMode = mode == .signup ? .login : .signup
                }
                .fontWeight(.semibold)
                Spacer()
                if mode == .login {
                    Button("Forgot password", action: forgotPassword).foregroundStyle(.secondary)
                }
            }
            .font(.subheadline)
        }
    }

    private func submitEmail() {
        guard !email.trimmed.isEmpty, !password.isEmpty, let mode = emailMode else { return }
        run {
            if mode == .signup {
                try await session.signUp(email: email, password: password)
            } else {
                try await session.signIn(email: email, password: password)
            }
        }
    }

    private func forgotPassword() {
        guard !email.trimmed.isEmpty else {
            alert = AlertMessage(title: "Enter your email first", message: "Type the email you signed up with, then tap Forgot password.")
            return
        }
        run {
            try await session.resetPassword(email: email)
            alert = AlertMessage(title: "Check your inbox", message: "We sent a reset link to \(email.trimmed).")
        }
    }

    private func run(_ work: @escaping () async throws -> Void) {
        busy = true
        Task {
            do {
                try await work()
            } catch {
                alert = AlertMessage(title: "Couldn't sign in", message: friendlyAuthError(error))
            }
            busy = false
        }
    }
}

extension View {
    func fieldStyle() -> some View {
        self.padding(.horizontal, 16)
            .frame(height: 50)
            .background(Color.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
}
