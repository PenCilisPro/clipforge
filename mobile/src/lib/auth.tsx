import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  OAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  type User,
} from "firebase/auth";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { auth } from "./firebase";

type AuthState = { user: User | null; ready: boolean };

const AuthContext = createContext<AuthState>({ user: null, ready: false });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ user: auth.currentUser, ready: false });
  useEffect(
    () => onAuthStateChanged(auth, (user) => setState({ user, ready: true })),
    []
  );
  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

export function signInWithEmail(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export function signUpWithEmail(email: string, password: string) {
  return createUserWithEmailAndPassword(auth, email.trim(), password);
}

export function resetPassword(email: string) {
  return sendPasswordResetEmail(auth, email.trim());
}

/** ID token from the native Google sheet (expo-auth-session) → Firebase. */
export function signInWithGoogleIdToken(idToken: string) {
  return signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
}

/**
 * Native Sign in with Apple. Apple receives the SHA-256 of a random nonce and
 * embeds it in the identity token; Firebase checks it against the raw nonce,
 * so a replayed token can't be used to sign in.
 * Returns false if the user cancelled.
 */
export async function signInWithApple(): Promise<boolean> {
  const rawNonce = Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    rawNonce
  );
  try {
    const result = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashedNonce,
    });
    if (!result.identityToken) throw new Error("Apple didn't return an identity token");
    await signInWithCredential(
      auth,
      new OAuthProvider("apple.com").credential({ idToken: result.identityToken, rawNonce })
    );
    return true;
  } catch (e) {
    if ((e as { code?: string }).code === "ERR_REQUEST_CANCELED") return false;
    throw e;
  }
}

export const signOut = () => fbSignOut(auth);

/** Firebase's error codes → something a person can act on. */
export function authErrorMessage(e: unknown): string {
  const code = (e as { code?: string }).code ?? "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Wrong email or password.";
    case "auth/email-already-in-use":
      return "That email already has an account. Log in instead.";
    case "auth/weak-password":
      return "Use at least 6 characters for your password.";
    case "auth/invalid-email":
      return "That email address doesn't look right.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a minute and try again.";
    case "auth/network-request-failed":
      return "No connection. Check your internet and try again.";
    case "auth/account-exists-with-different-credential":
      return "This email is already linked to a different sign-in method.";
    default:
      return e instanceof Error ? e.message : "Sign-in failed.";
  }
}
