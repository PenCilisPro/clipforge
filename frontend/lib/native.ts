"use client";

import {
  GoogleAuthProvider,
  OAuthProvider,
  signInWithCredential,
} from "firebase/auth";
import { auth } from "@/lib/firebase";

/**
 * True when the page is running inside the ClipForge iOS app (Capacitor
 * shell that loads this site). The native bridge injects window.Capacitor
 * before page scripts run, so this is safe to call during render on the
 * client; it is always false during SSR.
 */
export function isNativeApp(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } })
    .Capacitor;
  return !!cap?.isNativePlatform?.();
}

/**
 * Native sign-in for the iOS app. Google blocks OAuth inside embedded web
 * views (disallowed_useragent), so signInWithPopup cannot work there. The
 * native plugin runs the provider's own sheet and returns an ID token
 * (skipNativeAuth: true in the shell's config); we then sign the *web*
 * Firebase SDK in with that credential so Firestore listeners and the API's
 * ID-token checks behave exactly as they do on the website.
 */
export async function nativeSignIn(provider: "google" | "apple"): Promise<void> {
  const { FirebaseAuthentication } = await import("@capacitor-firebase/authentication");

  if (provider === "google") {
    const result = await FirebaseAuthentication.signInWithGoogle();
    const idToken = result.credential?.idToken;
    if (!idToken) throw new Error("Google sign-in was cancelled");
    await signInWithCredential(
      auth,
      GoogleAuthProvider.credential(idToken, result.credential?.accessToken)
    );
    return;
  }

  const result = await FirebaseAuthentication.signInWithApple();
  const idToken = result.credential?.idToken;
  const rawNonce = result.credential?.nonce;
  if (!idToken || !rawNonce) throw new Error("Apple sign-in was cancelled");
  await signInWithCredential(
    auth,
    new OAuthProvider("apple.com").credential({ idToken, rawNonce })
  );
}
