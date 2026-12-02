import type { CapacitorConfig } from "@capacitor/cli";

// The iOS app is a native shell around the hosted Next.js frontend.
// CLIPFORGE_APP_URL must be the production frontend origin (https only),
// e.g. CLIPFORGE_APP_URL=https://app.clipforge.app npx cap sync ios
const appUrl = process.env.CLIPFORGE_APP_URL;
if (!appUrl) {
  throw new Error("Set CLIPFORGE_APP_URL to the deployed frontend URL before running cap sync.");
}
const host = new URL(appUrl).hostname;

const config: CapacitorConfig = {
  appId: "app.clipforge.ios",
  appName: "ClipForge",
  // Offline fallback page only; the real UI is served from appUrl.
  webDir: "www",
  server: {
    url: appUrl,
    // Page navigations to these hosts stay in the app; anything else (e.g.
    // mailto:, social OAuth consent pages) opens outside it.
    allowNavigation: [host, "*.firebaseapp.com", "*.googleapis.com"],
    errorPath: "index.html",
  },
  ios: {
    // Inset the web view by the safe area so the site's fixed headers and
    // bottom bars clear the notch / home indicator without any CSS changes.
    contentInset: "always",
    backgroundColor: "#0a0a0a",
    limitsNavigationsToAppBoundDomains: false,
  },
  experimental: {
    ios: {
      spm: {
        // Link only the GoogleSignIn SDK, not Facebook. Needs Xcode 16.3+.
        swiftToolsVersion: "6.1",
        packageTraits: { "@capacitor-firebase/authentication": ["Google"] },
      },
    },
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 800,
      backgroundColor: "#0a0a0a",
      showSpinner: false,
    },
    FirebaseAuthentication: {
      // Native sign-in only returns credentials; the web Firebase SDK in the
      // page does the actual signInWithCredential so Firestore rules see it.
      skipNativeAuth: true,
      providers: ["google.com", "apple.com"],
    },
  },
};

export default config;
