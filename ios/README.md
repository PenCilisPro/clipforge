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
| **Clip editor** | CapCut-style layout: full-bleed preview, timecode/play bar, scrubbable timeline (fixed playhead, drag to scrub, pinch to zoom, tap the clip and drag its handles to trim, cached filmstrip thumbnails, caption/text/music tracks, mute toggle), undo/redo and a bottom tool bar that opens each tool as a sheet. **Trim**: start/end, set from playhead, split at playhead (captions split too). **Text**: 11 caption styles, 32 fonts, colour, 7 animations, position, size, width, letter spacing, words per screen, edit and delete caption lines, up to 10 text overlays (colour, bold, box, size, position, timing). **Brand**: outline and shadow (colour and size). **Frame**: 9:16, 1:1 or 16:9, fill or fit, blurred background, zoom, move, rotate, flip, volume, brightness, contrast, saturation, AI b-roll on/off. **Audio**: browse music by mood or search, preview, set project music, let AI pick. Also duplicate and re-render |
| **Calendar** | Month grid of scheduled posts with status dots, day detail, cancel, reschedule, quick-schedule on a day. Schedule any ready clip (also from a clip's long-press menu) to a connected channel with caption prefill |
| **Assistant** | AI chat with streamed replies, stop, suggestions, multiple chats saved on the device per account, credits shown. Text only (no photo attachments yet) |
| **Account** | Plan & billing (current plan, credits, plans, request a plan), free-upgrade request form with screenshot and request history, Connections (YouTube/Instagram/TikTok/Facebook OAuth, multiple channels, disconnect), Analytics (YouTube views/likes/comments per video), Settings (name, avatar, password), feedback with history and admin replies, Terms/Privacy, sign out, delete account |
| **Admin** (admin accounts only, opened from Account) | Users and credits, feedback replies, upgrade request approve/reject, pricing plan editor, FAQ editor, logo upload/reset |

**Tab bar:** custom glass bar (Home · Calendar · Create · Assistant · Account) with a larger raised Create button in the middle; hidden in the clip editor and while the keyboard is up.

**Design:** the new screens use Liquid Glass (`glassEffect`, glass button
styles) on iOS 26 when built with Xcode 26, and a frosted-material fallback
on iOS 17–25 or when built with Xcode 16 (see `Core/Glass.swift`).

**Needs the matching backend:** Connections (returns to the app via
`clipforge://connections`), Settings (`PATCH /api/me`) and feedback history
(`GET /api/feedback`) use backend changes made alongside this app; deploy the
backend before testing those.

Not ported yet: photo attachments in the assistant (needs the public R2
asset URL in Config.xcconfig).

**Editor preview vs. final render:** the preview approximates caption
fonts with the system font and uses simple shadows for outlines. The server
renders the real fonts and effects, so the final clip is the source of
truth.

## Install from a Windows PC (no Mac, free Apple ID)

GitHub's Macs build the app into a file, `ClipForge.ipa`, and
[Sideloadly](https://sideloadly.io) signs it with your Apple ID and puts it on
your iPhone. Sideloadly isn't made by Apple and asks for your Apple ID
password, so a spare Apple ID is the safer choice. The iPhone needs iOS 17 or
newer.

**Get the file:** on GitHub, open Actions → **iPhone file** → **Run
workflow**. When the run is done, open it and download **ClipForge** under
Artifacts. You need to be signed in to GitHub. Unzip the download to get
`ClipForge.ipa`. Artifacts are kept for 30 days.

**Install it:**

1. Install iTunes and iCloud from Apple's website. If you have the Microsoft
   Store versions, remove those first. Then install Sideloadly.
2. Plug in the iPhone, unlock it and tap **Trust**.
3. Open Sideloadly, drag in `ClipForge.ipa`, enter the Apple ID and press
   **Start**.
4. On the iPhone, open Settings → General → VPN & Device Management and trust
   your Apple ID. Then turn on Settings → Privacy & Security → Developer Mode;
   the iPhone restarts.

**After that:** a free Apple ID's install stops opening after 7 days. Leave
Sideloadly's automatic refresh on and it renews the app when the PC is on and
the iPhone is on the same Wi-Fi or plugged in. For a newer version, install the
new `.ipa` over the old one with the same Apple ID.

**Different from an App Store build:** there is no Sign in with Apple button,
because a free Apple ID can't sign that feature (the workflow sets `SIDELOAD`,
see `SignInView.swift`). Google and email sign-in are there. Sideloadly changes
the app's bundle ID, which the Firebase key, the Google sign-in and the
`clipforge://` return from Connections don't depend on.

## Build it (Mac with Xcode 16 or newer)

1. **Open the project:** double-click `ios/ClipForge.xcodeproj`. Xcode
   downloads the Swift packages (Firebase, GoogleSignIn) the first time,
   which takes a few minutes.
2. **Firebase:** Firebase console → Project settings → Add app → **iOS**,
   bundle ID `app.clipforge.ios`. Download `GoogleService-Info.plist` (you
   only need it to copy values from). Then Authentication → Sign-in method:
   enable **Apple** (Google and Email are already on for the website).
3. **Fill in `Config.xcconfig`** (top of the Xcode file list): your API URL,
   website URL, and the values from `GoogleService-Info.plist` (`API_KEY`,
   `GOOGLE_APP_ID`, `GCM_SENDER_ID`, `CLIENT_ID`, `REVERSED_CLIENT_ID`).
   If you run before doing this, the app shows which values are missing
   instead of crashing.
4. **Signing:** select the ClipForge target → **Signing & Capabilities** →
   pick your team. Press **Run** (⌘R).

None of the config values are secrets (the website ships the same kind to
every browser), but if you'd rather not commit yours, run
`git update-index --skip-worktree ios/Config.xcconfig` after editing it.

## Code map

```
ios/
  ClipForge.xcodeproj         the Xcode project
  Config.xcconfig             API URL, Firebase + Google values, team ID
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
