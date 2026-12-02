import * as AppleAuthentication from "expo-apple-authentication";
import * as Google from "expo-auth-session/providers/google";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Icon } from "@/components/ui";
import {
  authErrorMessage,
  resetPassword,
  signInWithApple,
  signInWithEmail,
  signInWithGoogleIdToken,
  signUpWithEmail,
} from "@/lib/auth";
import { config } from "@/lib/config";
import { colors, radius } from "@/lib/theme";

WebBrowser.maybeCompleteAuthSession();

export default function SignIn() {
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [emailMode, setEmailMode] = useState<null | "login" | "signup">(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<null | "apple" | "google" | "email">(null);

  // Google's own sign-in sheet (ASWebAuthenticationSession). Unlike an
  // embedded web view, Google allows this, and it returns an ID token that
  // signs Firebase in.
  const [googleRequest, , promptGoogle] = Google.useIdTokenAuthRequest({
    iosClientId: config.googleIosClientId,
    webClientId: config.googleWebClientId,
  });

  useEffect(() => {
    AppleAuthentication.isAvailableAsync().then(setAppleAvailable).catch(() => {});
  }, []);

  async function continueWithGoogle() {
    setBusy("google");
    try {
      const result = await promptGoogle();
      if (result.type !== "success") return; // cancelled or dismissed
      const idToken = result.params.id_token;
      if (!idToken) throw new Error("Google didn't return an ID token.");
      await signInWithGoogleIdToken(idToken);
    } catch (e) {
      Alert.alert("Google sign-in failed", authErrorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function run(kind: "apple" | "email", fn: () => Promise<unknown>) {
    setBusy(kind);
    try {
      await fn();
      // On success the auth listener swaps this screen out; nothing to do.
    } catch (e) {
      Alert.alert("Couldn't sign in", authErrorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  function submitEmail() {
    if (!email.trim() || !password) return;
    run("email", () =>
      emailMode === "signup" ? signUpWithEmail(email, password) : signInWithEmail(email, password)
    );
  }

  async function forgotPassword() {
    if (!email.trim()) {
      Alert.alert("Enter your email first", "Type the email you signed up with, then tap Forgot password.");
      return;
    }
    try {
      await resetPassword(email);
      Alert.alert("Check your inbox", `We sent a reset link to ${email.trim()}.`);
    } catch (e) {
      Alert.alert("Couldn't send reset email", authErrorMessage(e));
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.hero}>
            <View style={styles.logo}>
              <Icon name="bolt.fill" size={34} color="#fff" />
            </View>
            <Text style={styles.headline}>Long videos in.{"\n"}Viral clips out.</Text>
            <Text style={styles.sub}>
              Drop in a podcast or YouTube link. ClipForge finds the best moments and captions them.
            </Text>
          </View>

          <View style={styles.actions}>
            {appleAvailable && (
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
                buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
                cornerRadius={radius.md}
                style={styles.appleButton}
                onPress={() => run("apple", signInWithApple)}
              />
            )}
            <Button
              title="Continue with Google"
              variant="secondary"
              icon="g.circle.fill"
              loading={busy === "google"}
              disabled={!googleRequest || !!busy}
              onPress={continueWithGoogle}
            />

            {emailMode === null ? (
              <Button
                title="Continue with email"
                variant="ghost"
                icon="envelope"
                disabled={!!busy}
                onPress={() => setEmailMode("login")}
              />
            ) : (
              <View style={styles.form}>
                <TextInput
                  style={styles.input}
                  placeholder="Email"
                  placeholderTextColor={colors.faint}
                  autoCapitalize="none"
                  autoComplete="email"
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  value={email}
                  onChangeText={setEmail}
                  returnKeyType="next"
                  autoFocus
                />
                <TextInput
                  style={styles.input}
                  placeholder="Password"
                  placeholderTextColor={colors.faint}
                  secureTextEntry
                  autoComplete={emailMode === "signup" ? "new-password" : "current-password"}
                  textContentType={emailMode === "signup" ? "newPassword" : "password"}
                  value={password}
                  onChangeText={setPassword}
                  returnKeyType="go"
                  onSubmitEditing={submitEmail}
                />
                <Button
                  title={emailMode === "signup" ? "Create account" : "Log in"}
                  loading={busy === "email"}
                  disabled={!email.trim() || !password || (!!busy && busy !== "email")}
                  onPress={submitEmail}
                />
                <View style={styles.formFooter}>
                  <Text
                    style={styles.link}
                    onPress={() => setEmailMode(emailMode === "signup" ? "login" : "signup")}
                  >
                    {emailMode === "signup" ? "Have an account? Log in" : "New here? Create an account"}
                  </Text>
                  {emailMode === "login" && (
                    <Text style={styles.linkMuted} onPress={forgotPassword}>
                      Forgot password
                    </Text>
                  )}
                </View>
              </View>
            )}
          </View>

          <Text style={styles.legal}>
            By continuing you agree to the ClipForge Terms of Service and Privacy Policy.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { flexGrow: 1, padding: 24, justifyContent: "space-between", gap: 32 },
  hero: { marginTop: 48, gap: 14 },
  logo: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  headline: { color: colors.text, fontSize: 36, fontWeight: "800", lineHeight: 40, letterSpacing: -0.8 },
  sub: { color: colors.muted, fontSize: 17, lineHeight: 24 },
  actions: { gap: 12 },
  appleButton: { height: 50, width: "100%" },
  form: { gap: 12, marginTop: 4 },
  input: {
    height: 50,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 16,
    color: colors.text,
    fontSize: 17,
  },
  formFooter: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 4 },
  link: { color: colors.brand, fontSize: 15, fontWeight: "600" },
  linkMuted: { color: colors.muted, fontSize: 15 },
  legal: { color: colors.faint, fontSize: 12, textAlign: "center", lineHeight: 17 },
});
