import type { CaptionMark } from "./caption-text";
import type { HookStyle } from "./hook";

export type Plan = "free" | "pro" | "business";

export interface Profile {
  id: string;
  email: string | null;
  display_name: string | null;
  avatar_url: string | null;
  plan: Plan;
  credits_remaining: number;
  theme_preference: string;
  created_at: string;
}

export type ProjectStatus = "pending" | "processing" | "done" | "failed";

/** 'transcript' projects stop after transcription — no AI clips, no renders. */
export type ProjectMode = "clips" | "transcript";

export interface Project {
  id: string;
  user_id: string;
  title: string | null;
  source_url: string | null;
  source_type: "url" | "upload";
  original_video_path: string | null;
  duration_seconds: number | null;
  transcript_json: { transcript?: string; words?: TranscriptWord[] } | null;
  status: ProjectStatus;
  error_message: string | null;
  created_at: string;
  /** Best clip's thumbnail + score (dashboard list only; signed, ~1h). */
  cover?: { clip_id: string; thumbnail_url: string; score: number | null } | null;
  project_mode?: ProjectMode;
  clip_length_pref?: string;
  /** Moment styles the AI scouts for (max 4; see MOMENT_STYLES in the worker). */
  style_prefs?: string[];
  niche?: string;
  broll_enabled?: boolean;
  music_url?: string | null;
  music_storage_path?: string | null;
  music_title?: string | null;
  music_artist?: string | null;
  music_mood?: string | null;
  // Project-level caption defaults — applied to every clip in the project.
  caption_style?: Clip["caption_style"];
  caption_font?: Clip["caption_font"];
  caption_color?: string;
  caption_anim?: string | null;
  caption_stroke?: boolean;
  caption_stroke_color?: string;
  caption_stroke_size?: number;
  caption_shadow?: boolean;
  caption_shadow_color?: string;
  caption_shadow_size?: number;
  // Project-level 9:16 layout defaults — seeded onto every clip.
  video_fit?: VideoFit;
  video_background_blur?: boolean;
  /** "auto" follows the speaker, "off" crops the middle of the frame. */
  video_reframe?: "auto" | "off";
  /** Show the AI's on-screen hook in each clip's opening seconds. */
  show_hook?: boolean;
  /** Language spoken in the video; "auto" = detected. */
  language?: string;
  caption_highlight?: boolean;
  caption_emoji?: boolean;
  clips?: Clip[];
}

export type ClipStatus = "queued" | "rendering" | "ready" | "failed";

/**
 * How a landscape (16:9) source lands on the 9:16 canvas: "cover" zooms to
 * fill (edges cropped); "contain" keeps the whole frame visible — over a
 * blurred zoomed copy of the video when video_background_blur is on, else
 * black bars.
 */
export type VideoFit = "cover" | "contain";

export type CaptionStyle =
  | "classic"
  | "karaoke"
  | "bold-pop"
  | "neon"
  | "meme"
  | "green-screen"
  | "highlighter"
  | "ocean"
  | "bubblegum"
  | "royal"
  | "minimal-mono";

export type CaptionFontKey =
  | "anton"
  | "bebas-neue"
  | "archivo-black"
  | "poppins"
  | "bangers"
  | "luckiest-guy"
  | "titan-one"
  | "russo-one"
  | "righteous"
  | "permanent-marker"
  | "lato"
  | "bungee"
  | "alfa-slab-one"
  | "black-ops-one"
  | "pacifico"
  | "lobster"
  | "kanit"
  | "prompt"
  | "mitr"
  | "lilita-one"
  | "chewy"
  | "staatliches"
  | "rubik-mono-one"
  | "passion-one"
  | "dela-gothic-one"
  | "sigmar-one"
  | "abril-fatface"
  | "shrikhand"
  | "press-start-2p"
  | "monoton"
  | "caveat-brush"
  | "special-elite";

/**
 * A standalone text overlay placed on the clip canvas (editor preview + local
 * render). x/y are the block's CENTER as % of the canvas; size is font px on
 * the output canvas (caption Size model) — the same math the worker uses for
 * ASS \pos / \fs.
 */
export interface TextOverlay {
  id: string;
  text: string;
  font: CaptionFontKey;
  x: number;
  y: number;
  /** Font size in px on the output canvas (20-200) — same model as caption_size. */
  size: number;
  /** Wrap width as % of canvas width (default 90). */
  width?: number;
  color: string;
  bold: boolean;
  bg: boolean;
  /** On-screen window, clip-relative seconds. Absent = the whole clip. */
  start?: number;
  end?: number;
}

export interface Clip {
  id: string;
  project_id: string;
  user_id: string;
  title: string | null;
  hook_text: string | null;
  start_time: number;
  end_time: number;
  virality_score: number | null;
  reason: string | null;
  hashtags: string[];
  caption_style: CaptionStyle;
  caption_stroke: boolean;
  caption_shadow: boolean;
  caption_stroke_color: string;
  caption_stroke_size: number;
  caption_shadow_color: string;
  caption_shadow_size: number;
  /** Caption text color — '#ffffff' keeps the template's own default. */
  caption_color: string;
  caption_font: CaptionFontKey;
  /** Caption word-level animation preset id (see lib/caption-anim.ts). */
  caption_anim?: string | null;
  /** 9:16 layout for landscape sources ("cover" = zoomed fill). */
  video_fit: VideoFit;
  /** With video_fit "contain": blurred zoomed background vs black bars. */
  video_background_blur: boolean;
  /** "auto" follows the speaker, "off" crops the middle; null = project setting. */
  video_reframe?: "auto" | "off" | null;
  /** On-screen text for the opening seconds: "" = none, null = the AI's first hook. */
  hook_caption?: string | null;
  /** The hook's time on screen, fades and height (see lib/hook.ts); null = defaults. */
  hook_style?: Partial<HookStyle> | null;
  /** Where the last render put an automatically placed hook, % of the canvas height. */
  hook_auto_y?: number | null;
  /** Keywords drawn in color and the emoji shown with them; null = none picked. */
  caption_marks?: CaptionMark[] | null;
  /** Vertical caption placement on the canvas. */
  caption_position?: "top" | "middle" | "bottom";
  /** Explicit caption font size in px; 0/undefined = template default. */
  caption_size?: number;
  /** Output canvas: 9:16 (TikTok/Shorts), 16:9 (X/Twitter), 1:1 (Square). */
  output_aspect?: "9:16" | "16:9" | "1:1";
  /** Free caption placement (% of canvas; null = preset placement). */
  caption_x?: number | null;
  caption_y?: number | null;
  /** Video zoom (50-300%) + pan offsets (% of canvas). */
  video_scale?: number;
  video_x?: number;
  video_y?: number;
  /** CapCut-style adjust controls (editor "Adjust" panel). */
  video_volume?: number;
  video_rotate?: number;
  video_flip?: "none" | "h" | "v";
  video_brightness?: number;
  video_contrast?: number;
  video_saturation?: number;
  /** "Words per screen" regrouping (0 = off — use SRT lines as edited). */
  caption_words?: number | null;
  /** Caption wrap width as % of canvas width. */
  caption_width?: number | null;
  /** Caption letter spacing as % of caption font size (0 = style default). */
  caption_letter_spacing?: number | null;
  /** Standalone draggable text overlays rendered above the video. */
  text_overlays?: TextOverlay[] | null;
  srt_override: string | null;
  /** null = AI-planned at render, [] = explicitly off, otherwise [{start,end,src}] */
  broll_json: { start: number; end: number; src: string }[] | null;
  raw_clip_path: string | null;
  srt_path: string | null;
  storage_path: string | null;
  thumbnail_path: string | null;
  /** Canonical render id + provider; shotstack_render_id is the legacy mirror */
  render_id: string | null;
  render_provider: "creatomate" | "shotstack" | null;
  shotstack_render_id: string | null;
  status: ClipStatus;
  error_message: string | null;
  created_at: string;
}

export type JobType = "download" | "transcribe" | "analyze" | "render" | "publish";
export type JobStatus = "queued" | "active" | "completed" | "failed";

export interface Job {
  id: string;
  project_id: string | null;
  clip_id: string | null;
  job_type: JobType;
  status: JobStatus;
  error_message: string | null;
  /** Set while the job waits for the free transcription allowance to reset. */
  waiting_until?: string | null;
  created_at: string;
  updated_at: string;
}

export type Platform = "youtube" | "instagram" | "tiktok" | "facebook";
export type ScheduledStatus = "scheduled" | "publishing" | "published" | "failed" | "canceled";

export interface ScheduledPost {
  id: string;
  user_id: string;
  clip_id: string;
  platform: Platform;
  caption_text: string | null;
  scheduled_time_utc: string;
  status: ScheduledStatus;
  external_post_id: string | null;
  error_message: string | null;
  created_at: string;
  clips?: { title: string | null } | null;
}

export interface SocialConnection {
  id: string;
  user_id: string;
  platform: Platform;
  platform_account_id: string | null;
  platform_username: string | null;
  connected_at: string;
}

export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
}

export const PIPELINE_STAGES: { key: JobType; label: string }[] = [
  { key: "download", label: "Downloading video" },
  { key: "transcribe", label: "Transcribing audio" },
  { key: "analyze", label: "AI finding viral moments" },
  { key: "render", label: "Rendering clips" },
];

export const PLATFORM_LABELS: Record<Platform, string> = {
  youtube: "YouTube Shorts",
  instagram: "Instagram Reels",
  tiktok: "TikTok",
  facebook: "Facebook Reels",
};

export const CAPTION_STYLES: { key: Clip["caption_style"]; label: string; description: string }[] = [
  { key: "classic", label: "Classic", description: "Clean white captions" },
  { key: "karaoke", label: "Karaoke", description: "White captions on brand-orange box" },
  { key: "bold-pop", label: "Bold Pop", description: "Big uppercase captions on dark boxes" },
  { key: "neon", label: "Neon", description: "Glowing cyan captions on dark slabs" },
  { key: "meme", label: "Meme", description: "Heavy uppercase captions on black chips" },
  { key: "green-screen", label: "Green Screen", description: "White captions on a green box" },
  { key: "highlighter", label: "Highlighter", description: "Dark captions on a marker-yellow box" },
  { key: "ocean", label: "Ocean", description: "Ice-white captions on a deep blue slab" },
  { key: "bubblegum", label: "Bubblegum", description: "White captions on a hot-pink box" },
  { key: "royal", label: "Royal", description: "White captions on a royal-purple box" },
  { key: "minimal-mono", label: "Minimal Mono", description: "Quiet uppercase captions, no box" },
];

export const CAPTION_FONTS: {
  key: NonNullable<Clip["caption_font"]>;
  label: string;
  cssVar: string;
}[] = [
  { key: "anton", label: "Anton", cssVar: "var(--font-caption-anton)" },
  { key: "bebas-neue", label: "Bebas Neue", cssVar: "var(--font-caption-bebas)" },
  { key: "archivo-black", label: "Archivo Black", cssVar: "var(--font-caption-archivo)" },
  { key: "poppins", label: "Poppins Bold", cssVar: "var(--font-caption-poppins)" },
  { key: "bangers", label: "Bangers", cssVar: "var(--font-caption-bangers)" },
  { key: "luckiest-guy", label: "Luckiest Guy", cssVar: "var(--font-caption-luckiest)" },
  { key: "titan-one", label: "Titan One", cssVar: "var(--font-caption-titan)" },
  { key: "russo-one", label: "Russo One", cssVar: "var(--font-caption-russo)" },
  { key: "righteous", label: "Righteous", cssVar: "var(--font-caption-righteous)" },
  { key: "permanent-marker", label: "Permanent Marker", cssVar: "var(--font-caption-marker)" },
  { key: "lato", label: "Lato Black", cssVar: "var(--font-caption-lato)" },
  { key: "bungee", label: "Bungee", cssVar: "var(--font-caption-bungee)" },
  { key: "alfa-slab-one", label: "Alfa Slab One", cssVar: "var(--font-caption-alfa)" },
  { key: "black-ops-one", label: "Black Ops One", cssVar: "var(--font-caption-blackops)" },
  { key: "pacifico", label: "Pacifico", cssVar: "var(--font-caption-pacifico)" },
  { key: "lobster", label: "Lobster", cssVar: "var(--font-caption-lobster)" },
  { key: "kanit", label: "Kanit Bold", cssVar: "var(--font-caption-kanit)" },
  { key: "prompt", label: "Prompt Bold", cssVar: "var(--font-caption-prompt)" },
  { key: "mitr", label: "Mitr Bold", cssVar: "var(--font-caption-mitr)" },
  { key: "lilita-one", label: "Lilita One", cssVar: "var(--font-caption-lilita)" },
  { key: "chewy", label: "Chewy", cssVar: "var(--font-caption-chewy)" },
  { key: "staatliches", label: "Staatliches", cssVar: "var(--font-caption-staatliches)" },
  { key: "rubik-mono-one", label: "Rubik Mono One", cssVar: "var(--font-caption-rubikmono)" },
  { key: "passion-one", label: "Passion One", cssVar: "var(--font-caption-passion)" },
  { key: "dela-gothic-one", label: "Dela Gothic One", cssVar: "var(--font-caption-dela)" },
  { key: "sigmar-one", label: "Sigmar One", cssVar: "var(--font-caption-sigmar)" },
  { key: "abril-fatface", label: "Abril Fatface", cssVar: "var(--font-caption-abril)" },
  { key: "shrikhand", label: "Shrikhand", cssVar: "var(--font-caption-shrikhand)" },
  { key: "press-start-2p", label: "Press Start 2P", cssVar: "var(--font-caption-pressstart)" },
  { key: "monoton", label: "Monoton", cssVar: "var(--font-caption-monoton)" },
  { key: "caveat-brush", label: "Caveat Brush", cssVar: "var(--font-caption-caveatbrush)" },
  { key: "special-elite", label: "Special Elite", cssVar: "var(--font-caption-specialelite)" },
];
