import { Router } from "express";
import { z } from "zod";
import { supabaseAdmin } from "../lib/supabase.js";
import { r2Key, presignGet } from "../lib/r2.js";
import { enqueuePipeline } from "../lib/queues.js";
import { requireAuth } from "../middleware/auth.js";
import { perUser } from "../middleware/security.js";
import { isOwnPath, uploadProblem } from "../lib/guards.js";
import { ensureMonthlyCredits } from "../lib/credits.js";
import {
  aiConfigured,
  brollConfigured,
  planBrollSegments,
  pickMusicMood,
  searchStockClips,
} from "../lib/aiEnhance.js";
import { fetchCatalog } from "./music.js";

const router = Router();

// Per-user throttle for render-spawning endpoints: every re-render costs
// render-provider credits, and the global rate limiter alone permits ~120/min.
// In-memory (per instance) — sufficient for the single-render-worker setup.
const RENDER_WINDOW_MS = 60_000;
const RENDER_MAX_PER_WINDOW = 10;
const renderStarts = new Map();

function renderRateLimit(req, res, next) {
  const id = req.user?.id;
  if (!id) return next();
  const now = Date.now();
  const recent = (renderStarts.get(id) ?? []).filter((t) => now - t < RENDER_WINDOW_MS);
  if (recent.length >= RENDER_MAX_PER_WINDOW) {
    return res
      .status(429)
      .json({ error: "Too many renders started — wait a moment and try again." });
  }
  recent.push(now);
  renderStarts.set(id, recent);
  next();
}

const CAPTION_STYLES = [
  "classic", "karaoke", "bold-pop", "neon", "meme",
  "green-screen", "highlighter", "ocean", "bubblegum", "royal", "minimal-mono",
];
const CAPTION_FONTS = [
  "anton", "bebas-neue", "archivo-black", "poppins", "bangers", "luckiest-guy",
  "titan-one", "russo-one", "righteous", "permanent-marker",
  "lato", "bungee", "alfa-slab-one", "black-ops-one", "pacifico", "lobster",
  "kanit", "prompt", "mitr", "lilita-one", "chewy", "staatliches", "rubik-mono-one", "passion-one", "dela-gothic-one", "sigmar-one", "abril-fatface", "shrikhand", "press-start-2p", "monoton", "caveat-brush", "special-elite",
];

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
// 9:16 layout for landscape sources: "cover" = zoom to fill (cropped),
// "contain" = keep the whole frame (blurred zoomed background optional).
const VIDEO_FITS = ["cover", "contain"];
const layoutShape = {
  video_fit: z.enum(VIDEO_FITS).optional(),
  // Only meaningful with video_fit "contain": blurred zoomed background
  // behind the untouched frame instead of black bars.
  video_background_blur: z.boolean().optional(),
};
const effectShape = {
  ...layoutShape,
  caption_stroke: z.boolean().optional(),
  caption_shadow: z.boolean().optional(),
  caption_stroke_color: z.string().regex(HEX_COLOR).optional(),
  caption_stroke_size: z.coerce.number().int().min(1).max(10).optional(),
  caption_shadow_color: z.string().regex(HEX_COLOR).optional(),
  caption_shadow_size: z.coerce.number().int().min(1).max(10).optional(),
  // Caption text color ('#ffffff' = keep the template's own default).
  caption_color: z.string().regex(HEX_COLOR).optional(),
  // Vertical caption placement on the canvas.
  caption_position: z.enum(["top", "middle", "bottom"]).optional(),
  // Explicit caption font size in px; 0 = template default.
  caption_size: z.coerce.number().int().min(0).max(200).optional(),
  // Extra literal spaces between caption words (0 = off, max 5).
  caption_word_spacing: z.coerce.number().int().min(0).max(5).optional(),
  // Letter spacing as % of the caption font size (editor "Spacing" control).
  caption_letter_spacing: z.coerce.number().int().min(-10).max(100).optional(),
  // "Words per screen" regrouping (0 = off — render cues as edited).
  caption_words: z.coerce.number().int().min(0).max(12).optional(),
  // Caption wrap width as % of canvas width (editor "Width" slider).
  caption_width: z.coerce.number().int().min(20).max(100).optional(),
  // Caption animation id (editor Animation picker); rendered as ASS motion
  // tags by the local/Modal renderer. Free-form (max 32) so the frontend can
  // add new animations without a backend deploy.
  caption_anim: z.string().trim().max(32).optional(),
  // Custom caption anchor from the drag handle: % of canvas, block center.
  caption_x: z.coerce.number().finite().min(0).max(100).optional(),
  caption_y: z.coerce.number().finite().min(0).max(100).optional(),
  // CapCut-style frame zoom & pan (editor "Frame" tab): zoom as % of the
  // fitted frame (100 = untouched), pan as % of the output canvas. The
  // local/Modal renderer scales the fitted frame about the canvas center and
  // shifts the visible window; captions/overlays burn after the transform,
  // so text never zooms — same as the editor's overlay layer.
  video_scale: z.coerce.number().finite().min(50).max(300).optional(),
  video_x: z.coerce.number().finite().min(-50).max(50).optional(),
  video_y: z.coerce.number().finite().min(-50).max(50).optional(),
  // CapCut-style adjust controls. Volume applies on every render provider
  // (0 = muted); rotate/flip/color adjust render via the local/Modal
  // filtergraph, mirroring how zoom/pan and text overlays are tiered.
  video_volume: z.coerce.number().finite().min(0).max(2).optional(),
  video_rotate: z.coerce
    .number()
    .int()
    .refine((v) => [0, 90, 180, 270].includes(v), "Rotate must be 0/90/180/270")
    .optional(),
  video_flip: z.enum(["none", "h", "v"]).optional(),
  video_brightness: z.coerce.number().int().min(-50).max(50).optional(),
  video_contrast: z.coerce.number().int().min(-50).max(50).optional(),
  video_saturation: z.coerce.number().int().min(-100).max(100).optional(),
  // Output canvas: 9:16 (TikTok/Shorts), 16:9 (X/Twitter), 1:1 (Square).
  output_aspect: z.enum(["9:16", "16:9", "1:1"]).optional(),
  // "auto" = the crop follows the speaker, "off" = plain middle crop.
  video_reframe: z.enum(["auto", "off"]).optional(),
  // On-screen text for the first seconds; "" = none.
  hook_caption: z.string().trim().max(80).optional(),
  // Its time on screen, fades (seconds) and height (% of canvas; null = auto).
  hook_style: z
    .object({
      seconds: z.coerce.number().finite().min(1).max(10),
      fade_in: z.coerce.number().finite().min(0).max(2),
      fade_out: z.coerce.number().finite().min(0).max(2),
      y: z.number().finite().min(5).max(95).nullable(),
    })
    .optional(),
  // Keywords to color and the emoji to show with them. The renderer checks
  // each emoji again before it turns it into a picture address.
  caption_marks: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(60),
        highlight: z.boolean(),
        emoji: z.string().max(24).nullable(),
      })
    )
    .max(30)
    .optional(),
};

const regenerateSchema = z.object({
  caption_style: z.enum(CAPTION_STYLES),
  caption_font: z.enum(CAPTION_FONTS).optional(),
  ...effectShape,
});

// One editor text overlay ("+ Add text"): a standalone text block dragged
// onto the canvas. x/y are % of canvas (block center), size is font px on
// the output canvas — the same model as caption_size — width is the wrap
// width as % of canvas, bg toggles the caption-style box. Rendered by the
// local/Modal renderer with the caption mechanics; sanitized again there.
const clampNum = (v, min, max, dflt) =>
  Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : dflt;

const textOverlaySchema = z.object({
  id: z.string().trim().max(60).optional(),
  text: z.string().max(500),
  font: z.string().trim().max(40).optional(),
  // Ranges are clamped, not rejected: an editor build still posting the old
  // %-of-height size scale must not 400 the whole save — the stored row just
  // holds the clamped values until the new editor ships.
  x: z.coerce.number().finite().optional(),
  y: z.coerce.number().finite().optional(),
  size: z.coerce.number().finite().optional(),
  width: z.coerce.number().finite().optional(),
  color: z.string().regex(HEX_COLOR).optional(),
  bold: z.boolean().optional(),
  bg: z.boolean().optional(),
  // On-screen window, clip-relative seconds (timeline lane in the editor).
  // Absent = visible for the whole clip (overlays saved before timing).
  start: z.coerce.number().finite().optional(),
  end: z.coerce.number().finite().optional(),
});
const textOverlayListSchema = z
  .array(textOverlaySchema)
  .max(10)
  .transform((list) =>
    list.map(({ start, end, ...o }) => ({
      ...o,
      x: clampNum(o.x, 0, 100, 50),
      y: clampNum(o.y, 0, 100, 50),
      size: clampNum(o.size, 20, 200, 60),
      width: clampNum(o.width, 20, 100, 90),
      ...timingOf(start, end),
    }))
  );

/** Normalise an overlay's start/end: both or neither, end > start, ≥ 0. */
function timingOf(rawStart, rawEnd) {
  const st = Number(rawStart);
  const en = Number(rawEnd);
  if (rawStart == null || rawEnd == null || !Number.isFinite(st) || !Number.isFinite(en)) return {};
  const start = Math.max(0, Math.min(st, 3600));
  return { start, end: Math.max(start + 0.1, Math.min(en, 3600)) };
}

/**
 * Divide timed overlays at a clip-relative split point. Part 1 keeps the
 * blocks that start before the cut (ends clamped to it); part 2 gets the
 * ones that end after it, shifted so the cut is its 0:00. Untimed (legacy)
 * overlays span the whole clip, so both parts keep them unchanged.
 */
function splitOverlays(list, offset) {
  const all = Array.isArray(list) ? list : [];
  const timed = (o) =>
    o?.start != null && o?.end != null && Number.isFinite(Number(o.start)) && Number.isFinite(Number(o.end));
  const part1 = [];
  const part2 = [];
  for (const o of all) {
    if (!timed(o)) {
      part1.push(o);
      part2.push(o);
      continue;
    }
    const st = Number(o.start);
    const en = Number(o.end);
    if (st < offset - 0.05) part1.push({ ...o, end: Math.min(en, offset) });
    if (en > offset + 0.05) part2.push({ ...o, start: Math.max(0, st - offset), end: en - offset });
  }
  return { part1, part2 };
}

const editSchema = z.object({
  // Display name (also used as the suggested download file name).
  title: z.string().trim().max(200).optional(),
  caption_style: z.enum(CAPTION_STYLES).optional(),
  caption_font: z.enum(CAPTION_FONTS).optional(),
  ...effectShape,
  // Edited caption cues (clip-local SRT). Empty string clears a previous
  // override so the pipeline regenerates captions from the transcript.
  srt_content: z.string().max(20_000).optional(),
  // Editor text overlays ("+ Add text"); replaces the stored list wholesale.
  text_overlays: textOverlayListSchema.optional(),
  start_time: z.coerce.number().finite().min(0).optional(),
  end_time: z.coerce.number().finite().min(3).max(43_200).optional(),
  // Editor timeline cuts: the source ranges (absolute seconds) the render
  // keeps. One range covering the whole window clears earlier cuts, including
  // the AI's scene cuts (the renderer prefers clips.segments over intel_json).
  segments: z
    .array(
      z.object({
        start: z.coerce.number().finite().min(0).max(43_200),
        end: z.coerce.number().finite().min(0).max(43_200),
      })
    )
    .min(1)
    .max(200) // deleting single words adds a range each time
    .optional(),
});

/** R2 presigned URLs for video/SRT/thumbnail (fallback playback path). */
function signPlaybackJobs(clip, userId) {
  return [
    presignGet(r2Key("clips", clip.storage_path ?? clip.raw_clip_path), 60 * 60),
    clip.srt_path ? presignGet(r2Key("clips", clip.srt_path), 60 * 60) : null,
    clip.thumbnail_path && clip.user_id === userId
      ? presignGet(r2Key("assets", clip.thumbnail_path), 60 * 60)
      : null,
  ];
}

/** Signed playback URLs for the clip editor (final render if ready, else raw trim + SRT). */
router.get("/api/clips/:id/playback", requireAuth, async (req, res, next) => {
  try {
    const { data: clip, error } = await supabaseAdmin
      .from("clips")
      .select(
        "id, user_id, storage_path, raw_clip_path, srt_path, thumbnail_path, stream_uid, stream_ready, stream_playback_url"
      )
      .eq("id", req.params.id)
      .eq("user_id", req.user.id)
      .single();
    if (error || !clip) return res.status(404).json({ error: "Clip not found" });

    const videoPath = clip.storage_path ?? clip.raw_clip_path;
    if (!videoPath) {
      return res.status(409).json({ error: "No video available yet — wait for the render." });
    }

    // Defense in depth: clip rows were client-writable before hardening —
    // never sign a storage path outside the caller's own folder.
    const ownsPath = (p) => isOwnPath(p, req.user.id);
    if (!ownsPath(videoPath) || (clip.srt_path && !ownsPath(clip.srt_path))) {
      return res.status(403).json({ error: "Invalid clip path" });
    }

    // Playback is R2 presigned. The worker still mirrors finalized clips to
    // Cloudflare Stream (stream_uid/stream_ready on the doc), but we never
    // call the Stream API with a doc-sourced UID here: clip rows were
    // client-writable before hardening, and a value read from Firestore must
    // not shape a request URL. Re-enable Stream playback by storing the
    // playback URL server-side at finalize time (worker-side cache), not by
    // resolving it lazily from the UID.

    const [videoUrl, srtUrl, thumbUrl] = await Promise.all(signPlaybackJobs(clip, req.user.id));
    if (!videoUrl) return res.status(500).json({ error: "Could not sign video URL" });

    res.json({
      video_url: videoUrl,
      srt_url: srtUrl,
      thumbnail_url: thumbUrl,
      is_final_render: Boolean(clip.storage_path),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Signed URL for the project's ORIGINAL source video, used by the timeline
 * editor as the editing canvas. Split uploads (>40 MB) were stored as parts
 * behind a manifest.json — the browser can't play those, so callers get
 * `split: true` and fall back to trimming without source playback.
 */
router.get("/api/clips/:id/source-playback", requireAuth, async (req, res, next) => {
  try {
    const { data: clip, error } = await supabaseAdmin
      .from("clips")
      .select("id, projects(original_video_path, duration_seconds)")
      .eq("id", req.params.id)
      .eq("user_id", req.user.id)
      .single();
    if (error || !clip) return res.status(404).json({ error: "Clip not found" });

        // The Firestore shim returns FK embeds as an array ([project]); supabase
    // returns an object. Accept both so this works under either backend.
    const project = Array.isArray(clip.projects) ? clip.projects[0] ?? null : clip.projects ?? null;
    const videoPath = project?.original_video_path;
    const duration = project?.duration_seconds ?? null;
    if (!videoPath) {
      return res.status(409).json({ error: "No source video for this project." });
    }
    // The project owner could have tampered the stored path — only sign
    // sources under their own folder.
    if (!isOwnPath(videoPath, req.user.id)) {
      return res.status(403).json({ error: "Invalid source path" });
    }
    if (videoPath.endsWith("/manifest.json")) {
      return res.json({ video_url: null, split: true, duration });
    }

    const videoUrl = await presignGet(r2Key("source-videos", videoPath), 60 * 60);
    if (!videoUrl) return res.status(500).json({ error: "Could not sign source video URL" });

    res.json({ video_url: videoUrl, split: false, duration });
  } catch (err) {
    next(err);
  }
});

/**
 * Edit a clip (caption text, caption style, timing) and re-render it.
 * Caption edits persist as `srt_override`; timing changes re-trim from the
 * source. Overrides are cleared when timing changes without new captions so
 * captions never desync from the new window.
 */
router.post("/api/clips/:id/edit", requireAuth, renderRateLimit, async (req, res, next) => {
  try {
    const body = editSchema.parse(req.body);

    const { data: clip, error: clipError } = await supabaseAdmin
      .from("clips")
      .select("id, project_id, start_time, end_time")
      .eq("id", req.params.id)
      .eq("user_id", req.user.id)
      .single();
    if (clipError || !clip) return res.status(404).json({ error: "Clip not found" });

    const start = body.start_time ?? Number(clip.start_time);
    const end = body.end_time ?? Number(clip.end_time);
    if (end - start < 3) {
      return res.status(400).json({ error: "Clip must be at least 3 seconds long" });
    }
    const timingChanged =
      body.start_time !== undefined || body.end_time !== undefined;

    const updates = {
      status: "queued",
      error_message: null,
      storage_path: null,
      render_id: null,
      render_provider: null,
      shotstack_render_id: null,
    };
    if (body.title !== undefined) updates.title = body.title;
    if (body.caption_style) updates.caption_style = body.caption_style;
    if (body.caption_font) updates.caption_font = body.caption_font;
    if (body.caption_stroke !== undefined) updates.caption_stroke = body.caption_stroke;
    if (body.caption_shadow !== undefined) updates.caption_shadow = body.caption_shadow;
    if (body.video_background_blur !== undefined) {
      updates.video_background_blur = body.video_background_blur;
    }
    for (const key of [
      "caption_stroke_color",
      "caption_stroke_size",
      "caption_shadow_color",
      "caption_shadow_size",
      "caption_color",
      "caption_position",
      "caption_size",
      "caption_word_spacing",
      "caption_letter_spacing",
      "caption_words",
      "caption_width",
      "caption_anim",
      "caption_x",
      "caption_y",
      "video_scale",
      "video_x",
      "video_y",
      "video_volume",
      "video_rotate",
      "video_flip",
      "video_brightness",
      "video_contrast",
      "video_saturation",
      "output_aspect",
      "video_fit",
      "video_reframe",
      "hook_caption",
      "hook_style",
      "caption_marks",
    ]) {
      if (body[key] !== undefined) updates[key] = body[key];
    }
    if (timingChanged) {
      updates.start_time = start;
      updates.end_time = end;
    }
    if (body.srt_content !== undefined) updates.srt_override = body.srt_content || null;
    else if (timingChanged) updates.srt_override = null;
    if (body.text_overlays !== undefined) updates.text_overlays = body.text_overlays;
    if (body.segments !== undefined) {
      const kept = body.segments
        .map((s) => ({ start: Math.max(start, s.start), end: Math.min(end, s.end) }))
        .filter((s) => s.end - s.start > 0.05) // a short word between two cuts stays
        .sort((a, b) => a.start - b.start);
      const keptSeconds = kept.reduce((sum, s) => sum + (s.end - s.start), 0);
      if (kept.length === 0 || keptSeconds < 3) {
        return res.status(400).json({ error: "Clip must keep at least 3 seconds after cuts" });
      }
      updates.segments = kept;
    }

    const { data: updated, error: updateError } = await supabaseAdmin
      .from("clips")
      .update(updates)
      .eq("id", clip.id)
      .select("*")
      .single();
    if (updateError) throw updateError;

    const { data: jobRow, error: jobError } = await supabaseAdmin
      .from("jobs")
      .insert({
        project_id: clip.project_id,
        clip_id: clip.id,
        job_type: "render",
        status: "queued",
      })
      .select("id")
      .single();
    if (jobError) throw jobError;

    await enqueuePipeline("render", {
      projectId: clip.project_id,
      clipId: clip.id,
      jobRowId: jobRow.id,
    });

    res.json({ clip: updated });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.issues[0]?.message ?? "Invalid edit" });
    }
    next(err);
  }
});

// Clip columns that describe the edit — copied verbatim on split/duplicate.
const CLIP_COPY_COLUMNS =
  "id, project_id, user_id, title, hook_text, start_time, end_time, virality_score, reason, hashtags, " +
  "caption_style, caption_font, caption_color, caption_stroke, caption_stroke_color, caption_stroke_size, " +
  "caption_shadow, caption_shadow_color, caption_shadow_size, caption_position, caption_size, caption_word_spacing, caption_letter_spacing, caption_words, caption_width, caption_anim, caption_x, caption_y, output_aspect, " +
  "video_fit, video_background_blur, video_scale, video_x, video_y, " +
  "video_volume, video_rotate, video_flip, video_brightness, video_contrast, video_saturation, " +
  "srt_override, broll_json, text_overlays, segments, video_reframe, hook_caption, hook_style, caption_marks, intel_json";

/** The hook a clip shows now: the user's own choice, else the AI's first. */
function currentHook(clip) {
  return clip.hook_caption ?? clip.intel_json?.hook_captions?.[0] ?? "";
}

// B-roll segments: stock-provider URLs or the user's own uploaded MP4,
// referenced as storage:user-uploads/<uid>/broll/<file>.
const brollSegmentListSchema = z
  .array(
    z.object({
      start: z.coerce.number().finite().min(0).max(43_200),
      end: z.coerce.number().finite().min(0).max(43_200),
      src: z
        .string()
        .min(1)
        .refine((u) => {
          if (u.startsWith("storage:")) return STORAGE_SRC_RE.test(u);
          try {
            const host = new URL(u).hostname;
            return (
              u.startsWith("https:") &&
              (host === "pexels.com" || host.endsWith(".pexels.com") ||
               host === "pixabay.com" || host.endsWith(".pixabay.com"))
            );
          } catch {
            return false;
          }
        }, { message: "B-roll must come from the stock providers or your own uploads" }),
    })
    .refine((s) => s.end > s.start, { message: "Segment end must be after its start" })
    .transform((s) => ({ start: s.start, end: s.end, src: s.src }))
  )
  .max(8);

const splitSchema = z.object({
  at: z.coerce.number().finite().min(0).max(43_200),
  srt_part1: z.string().max(20_000).optional(),
  srt_part2: z.string().max(20_000).optional(),
  broll_part1: brollSegmentListSchema.optional(),
  broll_part2: brollSegmentListSchema.optional(),
});

/**
 * Split a clip into two at a source-time position: the current row becomes
 * part 1 (start → at), a new row is created for part 2 (at → end), and both
 * re-render. Caption cues / B-roll segments arrive pre-split from the editor
 * (clip-relative); an empty SRT string clears the override so that part's
 * captions regenerate from the transcript.
 */
router.post("/api/clips/:id/split", requireAuth, renderRateLimit, async (req, res, next) => {
  try {
    const body = splitSchema.parse(req.body);

    const { data: clip, error: clipError } = await supabaseAdmin
      .from("clips")
      .select(CLIP_COPY_COLUMNS)
      .eq("id", req.params.id)
      .eq("user_id", req.user.id)
      .single();
    if (clipError || !clip) return res.status(404).json({ error: "Clip not found" });

    const start = Number(clip.start_time);
    const end = Number(clip.end_time);
    if (body.at <= start + 3 || body.at >= end - 3) {
      return res.status(400).json({ error: "Both parts must be at least 3 seconds long" });
    }

    const overlaySplit = splitOverlays(clip.text_overlays, body.at - start);

    const { data: part1, error: updateError } = await supabaseAdmin
      .from("clips")
      .update({
        end_time: body.at,
        text_overlays: overlaySplit.part1,
        status: "queued",
        error_message: null,
        storage_path: null,
        render_id: null,
        render_provider: null,
        shotstack_render_id: null,
        srt_override: body.srt_part1 || null,
        ...(body.broll_part1 !== undefined ? { broll_json: body.broll_part1 } : {}),
      })
      .eq("id", clip.id)
      .select(CLIP_COPY_COLUMNS)
      .single();
    if (updateError) throw updateError;

    const { data: part2, error: insertError } = await supabaseAdmin
      .from("clips")
      .insert({
        project_id: clip.project_id,
        user_id: clip.user_id,
        title: clip.title ? `${clip.title} — Part 2` : null,
        hook_text: clip.hook_text,
        start_time: body.at,
        end_time: end,
        virality_score: clip.virality_score,
        reason: clip.reason,
        hashtags: clip.hashtags ?? [],
        caption_style: clip.caption_style,
        caption_font: clip.caption_font,
        caption_color: clip.caption_color,
        caption_stroke: clip.caption_stroke,
        caption_stroke_color: clip.caption_stroke_color,
        caption_stroke_size: clip.caption_stroke_size,
        caption_shadow: clip.caption_shadow,
        caption_shadow_color: clip.caption_shadow_color,
        caption_shadow_size: clip.caption_shadow_size,
        caption_position: clip.caption_position,
        caption_size: clip.caption_size,
        caption_word_spacing: clip.caption_word_spacing ?? 0,
        caption_letter_spacing: clip.caption_letter_spacing ?? 0,
        caption_words: clip.caption_words ?? 0,
        caption_width: clip.caption_width ?? 90,
        video_fit: clip.video_fit,
        video_background_blur: clip.video_background_blur,
        video_volume: clip.video_volume ?? 1,
        video_rotate: clip.video_rotate ?? 0,
        video_flip: clip.video_flip ?? "none",
        video_brightness: clip.video_brightness ?? 0,
        video_contrast: clip.video_contrast ?? 0,
        video_saturation: clip.video_saturation ?? 0,
        video_scale: clip.video_scale ?? 100,
        video_x: clip.video_x ?? 0,
        video_y: clip.video_y ?? 0,
        // Explicit nulls: recovery.js's stranded-clip query needs these to
        // exist on every clip row (Firestore can't query absent fields).
        storage_path: null,
        render_id: null,
        render_provider: null,
        shotstack_render_id: null,
        render_submitted_at: null,
        srt_override: body.srt_part2 || null,
        ...(body.broll_part2 !== undefined ? { broll_json: body.broll_part2 } : {}),
        // Timed overlays are divided at the cut (see splitOverlays); untimed
        // ones carry into both parts so the look stays the same.
        text_overlays: overlaySplit.part2,
        video_reframe: clip.video_reframe ?? null,
        caption_marks: clip.caption_marks ?? null,
        // The hook opens the clip, so only the first part keeps it.
        hook_caption: "",
        // Absolute source ranges: the worker clamps them to this part's window.
        segments: clip.segments ?? null,
        status: "queued",
      })
      .select(CLIP_COPY_COLUMNS)
      .single();
    if (insertError) throw insertError;

    for (const part of [part1, part2]) {
      const { data: jobRow, error: jobError } = await supabaseAdmin
        .from("jobs")
        .insert({
          project_id: clip.project_id,
          clip_id: part.id,
          job_type: "render",
          status: "queued",
        })
        .select("id")
        .single();
      if (jobError) throw jobError;
      await enqueuePipeline("render", {
        projectId: clip.project_id,
        clipId: part.id,
        jobRowId: jobRow.id,
      });
    }

    res.json({ part1, part2 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: "Invalid split" });
    }
    next(err);
  }
});

/**
 * Duplicate a clip: same window, captions, B-roll and style — the copy is
 * queued for its own render.
 */
router.post("/api/clips/:id/duplicate", requireAuth, renderRateLimit, async (req, res, next) => {
  try {
    const { data: clip, error: clipError } = await supabaseAdmin
      .from("clips")
      .select(CLIP_COPY_COLUMNS)
      .eq("id", req.params.id)
      .eq("user_id", req.user.id)
      .single();
    if (clipError || !clip) return res.status(404).json({ error: "Clip not found" });

    const { data: copy, error: insertError } = await supabaseAdmin
      .from("clips")
      .insert({
        project_id: clip.project_id,
        user_id: clip.user_id,
        title: clip.title ? `${clip.title} (copy)` : null,
        hook_text: clip.hook_text,
        start_time: clip.start_time,
        end_time: clip.end_time,
        virality_score: clip.virality_score,
        reason: clip.reason,
        hashtags: clip.hashtags ?? [],
        caption_style: clip.caption_style,
        caption_font: clip.caption_font,
        caption_color: clip.caption_color,
        caption_stroke: clip.caption_stroke,
        caption_stroke_color: clip.caption_stroke_color,
        caption_stroke_size: clip.caption_stroke_size,
        caption_shadow: clip.caption_shadow,
        caption_shadow_color: clip.caption_shadow_color,
        caption_shadow_size: clip.caption_shadow_size,
        caption_position: clip.caption_position,
        caption_size: clip.caption_size,
        caption_word_spacing: clip.caption_word_spacing ?? 0,
        caption_letter_spacing: clip.caption_letter_spacing ?? 0,
        caption_words: clip.caption_words ?? 0,
        caption_width: clip.caption_width ?? 90,
        video_fit: clip.video_fit,
        video_background_blur: clip.video_background_blur,
        video_volume: clip.video_volume ?? 1,
        video_rotate: clip.video_rotate ?? 0,
        video_flip: clip.video_flip ?? "none",
        video_brightness: clip.video_brightness ?? 0,
        video_contrast: clip.video_contrast ?? 0,
        video_saturation: clip.video_saturation ?? 0,
        video_scale: clip.video_scale ?? 100,
        video_x: clip.video_x ?? 0,
        video_y: clip.video_y ?? 0,
        srt_override: clip.srt_override,
        broll_json: clip.broll_json,
        // Same window, same timing — the copy keeps the overlays as they are.
        text_overlays: clip.text_overlays,
        video_reframe: clip.video_reframe ?? null,
        caption_marks: clip.caption_marks ?? null,
        hook_caption: currentHook(clip),
        hook_style: clip.hook_style ?? null,
        segments: clip.segments ?? null,
        status: "queued",
      })
      .select(CLIP_COPY_COLUMNS)
      .single();
    if (insertError) throw insertError;

    const { data: jobRow, error: jobError } = await supabaseAdmin
      .from("jobs")
      .insert({
        project_id: clip.project_id,
        clip_id: copy.id,
        job_type: "render",
        status: "queued",
      })
      .select("id")
      .single();
    if (jobError) throw jobError;
    await enqueuePipeline("render", {
      projectId: clip.project_id,
      clipId: copy.id,
      jobRowId: jobRow.id,
    });

    res.json({ clip: copy });
  } catch (err) {
    next(err);
  }
});

/**
 * Re-render a clip with a new caption style.
 * Resets the clip to `queued`, logs a render job and enqueues the stage.
 */
router.post("/api/clips/:id/regenerate", requireAuth, renderRateLimit, async (req, res, next) => {
  try {
    const body = regenerateSchema.parse(req.body);

    const { data: clip, error: clipError } = await supabaseAdmin
      .from("clips")
      .select("id, project_id, user_id, status")
      .eq("id", req.params.id)
      .eq("user_id", req.user.id)
      .single();
    if (clipError || !clip) {
      return res.status(404).json({ error: "Clip not found" });
    }
    // The render provider now trims directly from the stored project source,
    // so ready and failed clips can be regenerated without a temporary
    // raw-clip file.
    const canRetry = clip.status === "ready" || clip.status === "failed";
    if (!canRetry) {
      return res
        .status(409)
        .json({ error: "Wait for the first render to finish before regenerating this clip." });
    }

    const { data: updated, error } = await supabaseAdmin
      .from("clips")
      .update({
        caption_style: body.caption_style,
        ...(body.caption_font ? { caption_font: body.caption_font } : {}),
        ...(body.caption_stroke !== undefined ? { caption_stroke: body.caption_stroke } : {}),
        ...(body.caption_shadow !== undefined ? { caption_shadow: body.caption_shadow } : {}),
        ...(body.caption_stroke_color ? { caption_stroke_color: body.caption_stroke_color } : {}),
        ...(body.caption_stroke_size ? { caption_stroke_size: body.caption_stroke_size } : {}),
        ...(body.caption_shadow_color ? { caption_shadow_color: body.caption_shadow_color } : {}),
        ...(body.caption_shadow_size ? { caption_shadow_size: body.caption_shadow_size } : {}),
        ...(body.caption_color ? { caption_color: body.caption_color } : {}),
        ...(body.caption_position ? { caption_position: body.caption_position } : {}),
        ...(body.caption_size !== undefined ? { caption_size: body.caption_size } : {}),
        ...(body.caption_word_spacing !== undefined
          ? { caption_word_spacing: body.caption_word_spacing }
          : {}),
        ...(body.caption_letter_spacing !== undefined
          ? { caption_letter_spacing: body.caption_letter_spacing }
          : {}),
        ...(body.caption_words !== undefined ? { caption_words: body.caption_words } : {}),
        ...(body.caption_width !== undefined ? { caption_width: body.caption_width } : {}),
        ...(body.caption_anim !== undefined ? { caption_anim: body.caption_anim } : {}),
        ...(body.caption_x !== undefined ? { caption_x: body.caption_x } : {}),
        ...(body.caption_y !== undefined ? { caption_y: body.caption_y } : {}),
        ...(body.video_scale !== undefined ? { video_scale: body.video_scale } : {}),
        ...(body.video_x !== undefined ? { video_x: body.video_x } : {}),
        ...(body.video_y !== undefined ? { video_y: body.video_y } : {}),
        ...(body.output_aspect ? { output_aspect: body.output_aspect } : {}),
        ...(body.video_fit ? { video_fit: body.video_fit } : {}),
        ...(body.video_background_blur !== undefined
          ? { video_background_blur: body.video_background_blur }
          : {}),
        status: "queued",
        error_message: null,
        // Clear the previous render so the render stage re-processes the clip
        // instead of treating it as already finalized.
        storage_path: null,
        render_id: null,
        render_provider: null,
        shotstack_render_id: null,
      })
      .eq("id", clip.id)
      .select("*")
      .single();
    if (error) throw error;

    // Reuse the existing raw trim + SRT: jump straight to render.
    const { data: jobRow, error: jobError } = await supabaseAdmin
      .from("jobs")
      .insert({
        project_id: clip.project_id,
        clip_id: clip.id,
        job_type: "render",
        status: "queued",
      })
      .select("id")
      .single();
    if (jobError) throw jobError;

    await enqueuePipeline("render", {
      projectId: clip.project_id,
      clipId: clip.id,
      jobRowId: jobRow.id,
    });

    res.json({ clip: updated });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: "Invalid caption_style" });
    }
    next(err);
  }
});

const MUSIC_MOODS = [
  "upbeat", "chill", "dramatic", "corporate", "energetic", "happy", "epic", "background",
];

/** Every AI generation from the clip editor costs this many credits. */
const AI_CREDIT_COST = 10;

/** Load a user-owned clip together with its project transcript. */
async function loadClipWithProject(clipId, userId) {
  const { data: clip, error } = await supabaseAdmin
    .from("clips")
    .select("id, project_id, start_time, end_time, projects(id, user_id, transcript_json)")
    .eq("id", clipId)
    .eq("user_id", userId)
    .single();
  if (error || !clip) return { clip: null, error };
  // The Firestore shim returns the embed as an array, Supabase as an object.
  const project = Array.isArray(clip.projects) ? clip.projects[0] : clip.projects;
  // A clip row pointing at someone else's project must not open its transcript.
  if (!project || project.user_id !== userId) return { clip: null, error: null };
  return { clip: { ...clip, projects: project }, error: null };
}

/** Gate + atomic spend. Returns the new balance or null when unaffordable. */
async function spendCredits(userId, res) {
  await ensureMonthlyCredits(userId);
  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("credits_remaining")
    .eq("id", userId)
    .single();
  if (!profile || Number(profile.credits_remaining) < AI_CREDIT_COST) {
    res.status(402).json({
      error: `Not enough credits — an AI generation costs ${AI_CREDIT_COST} credits.`,
    });
    return null;
  }
  const { data: left, error } = await supabaseAdmin.rpc("deduct_credits", {
    p_user_id: userId,
    p_amount: AI_CREDIT_COST,
  });
  if (error) throw error;
  if (left == null) {
    res.status(402).json({
      error: `Not enough credits — an AI generation costs ${AI_CREDIT_COST} credits.`,
    });
    return null;
  }
  return left;
}

/**
 * Generate B-roll for a clip with AI (LLM plans the segments, Pexels/Pixabay
 * resolve them to stock clips). The plan is stored on the clip and used
 * verbatim at render time. Costs AI_CREDIT_COST credits on success.
 */
router.post("/api/clips/:id/broll/ai", requireAuth, perUser(10), async (req, res, next) => {
  try {
    if (!aiConfigured() || !brollConfigured()) {
      return res.status(501).json({ error: "AI b-roll is not configured yet." });
    }
    const { clip, error: clipError } = await loadClipWithProject(req.params.id, req.user.id);
    if (clipError || !clip) return res.status(404).json({ error: "Clip not found" });

    const start = Number(clip.start_time);
    const end = Number(clip.end_time);
    const segments = await planBrollSegments({
      transcriptJson: clip.projects?.transcript_json,
      clipStart: start,
      clipEnd: end,
      durationSeconds: end - start,
    });

    const left = await spendCredits(req.user.id, res);
    if (left == null) return;

    const { data: updated, error: updateError } = await supabaseAdmin
      .from("clips")
      .update({ broll_json: segments })
      .eq("id", clip.id)
      .select("id, broll_json")
      .single();
    if (updateError) throw updateError;

    res.json({ broll: segments, credits_remaining: left });
  } catch (err) {
    next(err);
  }
});

/**
 * Set the clip's B-roll mode without spending credits: "auto" (plan fresh
 * with AI at render time) or "none" (explicitly no B-roll).
 */
router.post("/api/clips/:id/broll", requireAuth, async (req, res, next) => {
  try {
    const body = z.object({ mode: z.enum(["auto", "none"]) }).parse(req.body);
    const { data: clip, error: clipError } = await supabaseAdmin
      .from("clips")
      .select("id")
      .eq("id", req.params.id)
      .eq("user_id", req.user.id)
      .single();
    if (clipError || !clip) return res.status(404).json({ error: "Clip not found" });

    const { data: updated, error: updateError } = await supabaseAdmin
      .from("clips")
      .update({ broll_json: body.mode === "auto" ? null : [] })
      .eq("id", clip.id)
      .select("id, broll_json")
      .single();
    if (updateError) throw updateError;
    res.json({ broll_json: updated.broll_json });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: "Invalid b-roll mode" });
    }
    next(err);
  }
});

/**
 * Pick background music for the clip's project with AI (LLM chooses the
 * mood from the transcript, Jamendo supplies the catalog). Updates the
 * project's music — applies on the next re-render. Costs credits.
 */
router.post("/api/clips/:id/music/ai", requireAuth, perUser(10), async (req, res, next) => {
  try {
    if (!aiConfigured()) {
      return res.status(501).json({ error: "AI music picking is not configured yet." });
    }
    const { clip, error: clipError } = await loadClipWithProject(req.params.id, req.user.id);
    if (clipError || !clip) return res.status(404).json({ error: "Clip not found" });

    const start = Number(clip.start_time);
    const end = Number(clip.end_time);
    const words = (clip.projects?.transcript_json?.words ?? []).filter(
      (w) => Number(w.end) > start && Number(w.start) < end
    );
    const transcriptText = words.map((w) => w.word).join(" ");
    if (!transcriptText.trim()) {
      return res.status(409).json({ error: "No transcript available for this clip yet." });
    }

    // AI mood picking is best-effort: fall back to a random mood instead of
    // failing the whole request when the model errors or returns junk.
    let mood;
    try {
      mood = await pickMusicMood({ transcriptText, moods: MUSIC_MOODS });
    } catch (err) {
      console.warn("AI mood pick failed, using fallback:", err?.message ?? err);
      mood = MUSIC_MOODS[Math.floor(Math.random() * MUSIC_MOODS.length)];
    }
    let catalog;
    try {
      catalog = await fetchCatalog();
    } catch (err) {
      console.error("Music catalog fetch failed:", err?.message ?? err);
      return res.status(502).json({ error: "The music catalog is unavailable right now." });
    }
    const matching = catalog.filter((t) => t.tags.includes(mood));
    const pool = matching.length > 0 ? matching : catalog;
    const track = pool.find((t) => t.duration >= end - start) ?? pool[0];
    if (!track) {
      return res.status(502).json({ error: "The music catalog is unavailable right now." });
    }

    const left = await spendCredits(req.user.id, res);
    if (left == null) return;

    const { error: updateError } = await supabaseAdmin
      .from("projects")
      .update({
        music_url: track.audio,
        music_storage_path: null,
        music_title: track.name,
        music_artist: track.artist,
        music_mood: mood,
      })
      .eq("id", clip.project_id);
    if (updateError) throw updateError;

    res.json({
      track: { name: track.name, artist: track.artist, audio: track.audio, mood },
      credits_remaining: left,
    });
  } catch (err) {
    next(err);
  }
});

/** Keyword/category stock-footage search for the editor's b-roll picker (free). */
router.get("/api/clips/:id/broll/search", requireAuth, perUser(40), async (req, res, next) => {
  try {
    if (!brollConfigured()) {
      return res.status(501).json({ error: "Stock footage is not configured yet." });
    }
    const q = z.string().trim().min(2).max(80).parse(String(req.query.q ?? ""));
    const results = await searchStockClips(q);
    res.json({ query: q, results });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: "Search needs a keyword (2-80 chars)" });
    }
    next(err);
  }
});

const STORAGE_SRC_RE = /^storage:user-uploads\/(.+)$/;

/** Uploaded MP4 src "storage:user-uploads/<uid>/broll/<file>" → its path. */
function parseStorageSrc(src) {
  return String(src).match(STORAGE_SRC_RE)?.[1] ?? null;
}

const brollSegmentSchema = z.object({ segments: brollSegmentListSchema });

/** Replace the clip's manually-curated b-roll segments (free). */
router.post("/api/clips/:id/broll/segments", requireAuth, async (req, res, next) => {
  try {
    const body = brollSegmentSchema.parse(req.body);

    // Uploaded MP4 segments must live under the caller's own folder and exist.
    for (const seg of body.segments) {
      const path = parseStorageSrc(seg.src);
      if (!path) continue;
      if (!isOwnPath(path, req.user.id, "broll/")) {
        return res.status(400).json({ error: "Invalid uploaded B-roll file" });
      }
      const problem = await uploadProblem(r2Key("user-uploads", path), "broll");
      if (problem) return res.status(400).json({ error: problem });
    }

    const { data: clip, error: clipError } = await supabaseAdmin
      .from("clips")
      .select("id")
      .eq("id", req.params.id)
      .eq("user_id", req.user.id)
      .single();
    if (clipError || !clip) return res.status(404).json({ error: "Clip not found" });

    const { data: updated, error: updateError } = await supabaseAdmin
      .from("clips")
      .update({ broll_json: body.segments })
      .eq("id", clip.id)
      .select("id, broll_json")
      .single();
    if (updateError) throw updateError;
    res.json({ broll: updated.broll_json });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.issues[0]?.message ?? "Invalid segments" });
    }
    next(err);
  }
});

export default router;
