import type { ExpoConfig } from "expo/config";

// Google sign-in on iOS returns to the app through the iOS OAuth client's
// reversed client ID, e.g. com.googleusercontent.apps.1234-abcd.
const googleIosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? "";
const googleScheme = googleIosClientId
  ? googleIosClientId.split(".").reverse().join(".")
  : undefined;

const config: ExpoConfig = {
  name: "ClipForge",
  slug: "clipforge",
  version: "1.0.0",
  scheme: googleScheme ? ["clipforge", googleScheme] : "clipforge",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "dark",
  backgroundColor: "#0A0A0A",
  ios: {
    bundleIdentifier: "app.clipforge.ios",
    supportsTablet: false,
    usesAppleSignIn: true,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      NSPhotoLibraryUsageDescription:
        "ClipForge needs your videos so you can upload them and turn them into clips.",
      NSPhotoLibraryAddUsageDescription: "ClipForge saves finished clips to your Photos.",
      NSCameraUsageDescription: "ClipForge uses the camera when you record a video to clip.",
      NSMicrophoneUsageDescription: "ClipForge records audio with videos you capture.",
    },
  },
  android: {
    package: "app.clipforge",
    adaptiveIcon: {
      backgroundColor: "#FF7029",
      foregroundImage: "./assets/android-icon-foreground.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
  },
  plugins: [
    "expo-router",
    "expo-video",
    "expo-image",
    "expo-sharing",
    "expo-secure-store",
    "expo-font",
    "expo-web-browser",
    "expo-apple-authentication",
    [
      "expo-splash-screen",
      { backgroundColor: "#0A0A0A", image: "./assets/splash-icon.png", imageWidth: 96 },
    ],
    [
      "expo-image-picker",
      { photosPermission: "ClipForge needs your videos so you can upload them and turn them into clips." },
    ],
    [
      "expo-media-library",
      {
        savePhotosPermission: "ClipForge saves finished clips to your Photos.",
        granularPermissions: ["video"],
      },
    ],
  ],
  experiments: { typedRoutes: true },
};

export default config;
