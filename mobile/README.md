# ClipForge iOS app

A native iOS shell (Capacitor 8) around the hosted ClipForge web app. The app
loads the deployed Next.js frontend from `CLIPFORGE_APP_URL`; native code adds
Google and Apple sign-in, the app icon and the splash screen. Every web deploy
ships to the app straight away, with no App Store update needed. Only native changes
(this folder) need a new build.

## What it does natively

| Concern | How |
|---|---|
| Google sign-in | Google blocks OAuth in embedded web views, so `signInWithPopup` can't work. `@capacitor-firebase/authentication` runs the native Google sheet, then the page signs the web Firebase SDK in with that ID token (`frontend/lib/native.ts`). |
| Sign in with Apple | Required by App Review 4.8 once Google sign-in is offered. Shown only inside the app. |
| Safe areas | `contentInset: "always"` keeps the site clear of the notch and home indicator. |
| Uploads | `<input type="file">` opens the iOS photo picker; the usage strings are in `Info.plist`. |

## One-time setup (on a Mac)

Requirements: Xcode 16.3+ (the Swift package manifest uses tools 6.1), Node 22+,
and an Apple Developer account.

1. **Firebase console → Project settings → Add app → iOS**, bundle ID
   `app.clipforge.ios`. Download `GoogleService-Info.plist`.
2. **Firebase console → Authentication → Sign-in method**: enable **Google**
   (already on for the web) and **Apple**.
3. **Apple Developer → Identifiers → `app.clipforge.ios`**: enable the
   *Sign In with Apple* capability.
4. Install and configure:
   ```bash
   cd mobile
   npm install
   node scripts/configure-ios.mjs ~/Downloads/GoogleService-Info.plist
   CLIPFORGE_APP_URL=https://<your-production-frontend> npx cap sync ios
   npx cap open ios
   ```
5. In Xcode, open **App target → Signing & Capabilities**, pick your team, and run on a device.

Run `npx cap sync ios` with the same `CLIPFORGE_APP_URL` again whenever you
change `capacitor.config.ts` or update plugins.

## Known gaps before App Store submission

- **Guideline 4.2 (minimum functionality).** Reviewers reject apps that are
  just a website in a frame. Native sign-in alone may not be enough. Expect to
  need at least one of: push notifications when a clip finishes rendering,
  saving clips to the Photos library, or the native share sheet for finished clips.
- **Guideline 3.1.1 (in-app purchase).** Billing is currently a mailto link,
  which is fine. As soon as the app sells credits or a subscription, digital
  purchases inside the app must use Apple IAP, or the app must hide the
  purchase flow entirely.
- **Downloads don't work in the app.** Capacitor's iOS web view ignores
  `<a download>` / blob URLs, so the transcript export on the project page
  does nothing on iOS today, and so does any clip download. Fix: in the
  app, route these through `@capacitor/share` / `@capacitor/filesystem`.
  That fix also helps with 4.2 above.
- **Account deletion (5.1.1(v)).** Already in the web app's settings. Keep it
  reachable in the iOS app.
- **iPhone only.** `TARGETED_DEVICE_FAMILY = 1` and portrait only. iPad needs
  its own screenshots and layout review.
- **Offline.** With no connection the app shows `www/index.html`, a static
  "can't reach ClipForge" page.
