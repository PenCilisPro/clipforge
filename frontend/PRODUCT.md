# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: **clippers**, confirmed by the owner (2026-12-01): people who cut *other* creators' long-form content (streams, podcasts, YouTube videos) into short vertical clips and post them at volume, often across several accounts. When needs conflict, design favours this user.

Secondary audiences named in existing landing copy: podcasters, streamers, educators, agencies and teams. They are supported but do not win ties.

## Product Purpose

ClipForge turns a long video (pasted link or uploaded file, up to 1 GB) into short 9:16 clips with word-by-word captions, then schedules or downloads them. Success for the user is getting postable clips out of a long source without scrubbing a timeline.

## Positioning

**Built for clippers** (owner, 2026-12-01). Opus Clip is the reference competitor and does the same core job; ClipForge's angle is the clipper workflow: many sources in, many clips reviewed fast, posted across platforms and accounts.

Limits on the claim: the angle is about who the product is shaped for, not a proven mechanism. Do not claim price, speed or quality superiority, "only" or "first". The connections page offers "Add channel" per platform, so several accounts per platform appear supported in the UI (seen 2026-12-01); the backend publishing path for multiple accounts was not verified. Confirm before marketing copy claims multi-account posting.

## Operating Context

- Entry point is a pasted video URL (YouTube, Twitch, Zoom, Vimeo, podcast hosts) or a direct upload.
- Pipeline per project: download, transcribe (word-level), AI moment analysis with a virality score per clip, cloud render at 1080×1920 with burned-in captions, finalize.
- Output is reviewed in the dashboard (clip list sorted by score, clip editor, caption styles), then downloaded or scheduled to TikTok, YouTube Shorts, Instagram Reels and Facebook.
- Processing is asynchronous and can take a while; users wait on a pipeline tracker.

## Capabilities and Constraints

- Web app: Next.js 14 (App Router), Tailwind, shadcn/ui, Framer Motion; dark theme by default with a light theme.
- Auth via Firebase; data in Firestore; files in Cloudflare R2.
- Plans billed by upload minutes per month (Free 60, Pro 600, Business 3,000); live prices come from the API.
- Caption styling: preset fonts bundled in the app so previews match renders.
- Existing theme colours are fixed by the owner: graphite neutrals with one orange accent (`#FF7029` in code). Do not change them.

## Brand Commitments

- Name: ClipForge.
- Theme colours above are binding. Note: README still cites `#FF5D1C`; the shipped code uses `#FF7029`, and the code is authoritative.
- Voice in current copy: plain, concrete, no hype; names the mechanism ("picks the best moments, reframes to 9:16, adds captions").

## Evidence on Hand

None. No real testimonials, customer logos, usage numbers or self-produced demo footage exist. Landing imagery is stock photography (`lib/stock.ts`). Future work must not fabricate quotes, creator names, follower counts, clip counts or ratings.

## Product Principles

1. Link in, clips out: the paste-a-link field is the product's front door and stays one action away.
2. Volume without a timeline: favour flows that let a clipper process many sources and review many clips quickly.
3. Show the score: clips are ranked by virality score so the best ones are reviewed first.
4. Honest by default: no invented proof or differentiators.
