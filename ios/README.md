# ClipForge for iOS (SwiftUI)

A native SwiftUI app (iOS 17+, iPhone) that uses the same Express API and
Firebase project as the website. About 4,200 lines of Swift.

> **Status: written but never compiled.** It was written in a Linux
> environment with no Swift compiler. Expect a round of compile fixes on
> first build. The bracket structure has been checked, and every request
> body matches the backend's validation in `backend/src/routes/*.js`.

## What's in it

| Area | Features |
|---|---|
| **Sign in** | Sign in with Apple, Google, email/password, password reset |
| **Home** | Project feed with covers and live pipeline status, search, pull to refresh, auto-refresh while processing |
| **Create** | Link (with paste button) or Photos picker. Clips or transcript-only, clip length, clip count (Pro), moment styles, AI b-roll, rights confirmation. Upload streams from disk with progress and cancel |
| **Project** | Pipeline steps, clips sorted by virality, share transcript, delete. Long-press a clip to edit, save to Photos, share or duplicate |
| **Player** | Full-screen vertical swipe between clips, save to Photos, share sheet, copy caption with hashtags |
| **Clip editor** | **Trim**: start/end, set from playhead, split at playhead (captions split too). **Text**: 11 caption styles, 32 fonts, colour, 7 animations, position, size, width, letter spacing, words per screen, edit and delete caption lines, up to 10 text overlays (colour, bold, box, size, position, timing). **Brand**: outline and shadow (colour and size). **Frame**: 9:16, 1:1 or 16:9, fill or fit, blurred background, zoom, move, rotate, flip, volume, brightness, contrast, saturation, AI b-roll on/off. **Audio**: browse music by mood or search, preview, set project music, let AI pick. Also duplicate and re-render |
| **Account** | Plan, credits, send feedback, Terms/Privacy, sign out, delete account |
| **Admin** (admin accounts only) | Users and credits, feedback replies, upgrade request approve/reject, pricing plan editor, FAQ editor, logo upload/reset |

Not ported (still website-only): scheduling and calendar, social account
connections, analytics, the AI assistant, upgrade request form, billing
pages.

**Editor preview vs. final render:** the preview approximates caption
fonts with the system font and uses simple shadows for outlines. The server
renders the real fonts and effects, so the final clip is the source of
truth.

## Build it (Mac with Xcode 16 or newer)

1. **Install XcodeGen** (generates the Xcode project from `project.yml`):
   ```bash
   brew install xcodegen
   ```
2. **Firebase:** Firebase console → Project settings → Add app → **iOS**,
   bundle ID `app.clipforge.ios`. Download `GoogleService-Info.plist` into
   this `ios/` folder. Then Authentication → Sign-in method: enable
   **Apple** (Google and Email are already on for the website).
3. **Config:**
   ```bash
   cd ios
   cp Config.xcconfig.example Config.xcconfig
   ```
   Fill in your API URL, website URL, `REVERSED_CLIENT_ID` (from
   `GoogleService-Info.plist`) and your Apple team ID.
4. **Generate and open:**
   ```bash
   xcodegen
   open ClipForge.xcodeproj
   ```
   Xcode resolves the Swift packages (Firebase, GoogleSignIn) on first
   open, which takes a few minutes.
5. In Xcode: **Signing & Capabilities** → pick your team. The Sign in with
   Apple capability comes from `ClipForge.entitlements`. Press Run.

Re-run `xcodegen` after adding or removing Swift files. Don't edit
`ClipForge.xcodeproj` by hand: it's generated and gitignored.

## Code map

```
ios/
  project.yml                 Xcode project definition (XcodeGen)
  Config.xcconfig.example     API URL, Google URL scheme, team ID
  ClipForge/
    App/ClipForgeApp.swift    entry point, root view, tab bar
    Core/                     API client, Firebase session, models, upload, theme
    Features/
      Auth/  Home/  Create/  Project/  Player/  Account/  Admin/
      Editor/                 editor screen, panels, preview, SRT + request body
```

## Before App Store submission

- **Payments (3.1.1):** the app shows plan and credits but never sells
  anything. Keep it that way, or add in-app purchase.
- **Admin tab:** it's only visible to admin accounts, and the backend
  enforces admin on every `/api/admin` route. Admin features are still
  reachable from a public build, so test them as an admin before shipping.
- Give App Review a test account with credits and a finished project.
