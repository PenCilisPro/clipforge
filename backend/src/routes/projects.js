import { Router } from "express";
import { z } from "zod";
import { supabaseAdmin } from "../lib/supabase.js";
import {
  remove as r2Remove,
  objectSize,
  listByPrefix,
  presignGet,
  r2Key,
} from "../lib/r2.js";
import { enqueuePipeline } from "../lib/queues.js";
import { requireAuth } from "../middleware/auth.js";
import { perUser } from "../middleware/security.js";
import { isJamendoUrl, isOwnPath, isPublicWebUrl, uploadProblem } from "../lib/guards.js";
import { isProOrAdmin } from "../lib/tiers.js";
import { ensureMonthlyCredits } from "../lib/credits.js";
import { cached, getProjectDetail, setProjectDetail } from "../lib/responseCache.js";
import {
  buildDocx,
  buildMarkdown,
  buildPdf,
  transcriptFilename,
} from "../lib/transcript-export.js";

const router = Router();

const CLIP_LENGTH_PREFS = ["10-14", "15-30", "31-45", "60+", "ai_optimized"];
// Tiers above "1-5" require a paid plan (pro/business) or an admin account.
const CLIP_COUNT_TIERS = ["1-5", "6-10", "11-15"];
// Moment styles the AI scouts for (analyze → clipIntel stylePrefs). Kept in
// sync with worker/src/lib/clipIntel.js MOMENT_STYLES.
const MOMENT_STYLES = [
  "funny", "wholesome", "sad", "hype", "inspiring", "dramatic", "informative", "controversial",
];
// Content niches — kept in sync with NICHES in worker/src/lib/viralPatterns.js.
const NICHES = [
  "auto", "podcast", "business", "finance", "fitness", "self_improvement", "relationships",
  "comedy", "true_crime", "tech", "education", "gaming", "faith", "food",
];
// Spoken language of the video; "auto" lets the transcriber work it out.
const LANGUAGES = ["auto", "th", "en", "es", "pt", "fr", "de", "it", "ru", "hi", "id", "vi", "zh", "ja", "ko"];
const MUSIC_MOODS = [
  "upbeat", "chill", "dramatic", "corporate", "energetic", "happy", "epic", "background",
];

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

// Source uploads are capped at 1 GiB: everything above that makes the
// constrained 0.2 vCPU / 512 MB pipeline service thrash (audio extraction and
// the temporary PCM file both scale with source size). Rendering itself
// happens remotely from a signed URL, so lifting this later only needs a
// bigger container.
const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 64 * 1024;

// Project-level caption defaults — applied to EVERY clip the project creates
// (the analyze stage seeds them onto each clip row).
const captionDefaultsShape = {
  caption_style: z.enum(CAPTION_STYLES).default("karaoke"),
  caption_font: z.enum(CAPTION_FONTS).default("anton"),
  // '#ffffff' keeps the template's own default text color.
  caption_color: z.string().regex(HEX_COLOR).default("#ffffff"),
  caption_stroke: z.boolean().default(false),
  caption_stroke_color: z.string().regex(HEX_COLOR).default("#000000"),
  caption_stroke_size: z.coerce.number().int().min(1).max(10).default(4),
  caption_shadow: z.boolean().default(false),
  caption_shadow_color: z.string().regex(HEX_COLOR).default("#000000"),
  caption_shadow_size: z.coerce.number().int().min(1).max(10).default(6),
  // 9:16 layout for landscape sources: "cover" zooms to fill (cropped),
  // "contain" keeps the whole frame over a blurred zoomed copy of the video.
  video_fit: z.enum(["cover", "contain"]).default("cover"),
  video_background_blur: z.boolean().default(true),
  // Follow the speaker instead of cropping the middle; opening hook on/off.
  video_reframe: z.enum(["auto", "off"]).default("auto"),
  show_hook: z.boolean().default(true),
  // AI-picked keywords in color, and emoji over the captions.
  caption_highlight: z.boolean().default(true),
  caption_emoji: z.boolean().default(true),
};

const createSchema = z
  .object({
    source_type: z.enum(["url", "upload"]),
    // 'transcript' projects stop after transcription — no AI clips, no renders.
    mode: z.enum(["clips", "transcript"]).default("clips"),
    source_url: z
      .string()
      .max(2000)
      .refine(isPublicWebUrl, "Paste a public http(s) link to a video")
      .optional(),
    storage_path: z.string().min(1).optional(),
    title: z.string().max(200).nullish(),
    clip_length_pref: z.enum(CLIP_LENGTH_PREFS).default("ai_optimized"),
    clip_count_tier: z.enum(CLIP_COUNT_TIERS).default("1-5"),
    // Style of the project — the moment vibes the AI should scout for
    // (wholesome, funny, sad, ...). Max 4; unknown keys rejected.
    style_prefs: z.array(z.enum(MOMENT_STYLES)).max(4).default([]),
    niche: z.enum(NICHES).default("auto"),
    language: z.enum(LANGUAGES).default("auto"),
    broll_enabled: z.boolean().default(true),
    music_url: z
      .string()
      .url()
      .refine(isJamendoUrl)
      .optional(),
    music_title: z.string().trim().max(200).optional(),
    music_artist: z.string().trim().max(200).optional(),
    music_mood: z.enum(MUSIC_MOODS).optional(),
    // The user ticked "I own this video or have permission to use it".
    // Optional so older clients keep working; stored as an audit record.
    rights_confirmed: z.boolean().optional(),
    ...captionDefaultsShape,
  })
  .refine((data) => data.source_type === "upload" || !!data.source_url, {
    message: "source_url is required for url projects",
  })
  .refine((data) => data.source_type === "url" || !!data.storage_path, {
    message: "storage_path is required for upload projects",
  })
  .refine((data) => !data.music_url || (!!data.music_title && !!data.music_mood), {
    message: "music_title and music_mood are required with music_url",
  });

async function insertJobRow(projectId, jobType, clipId = null) {
  const { data, error } = await supabaseAdmin
    .from("jobs")
    .insert({ project_id: projectId, clip_id: clipId, job_type: jobType, status: "queued" })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

router.post("/api/projects", requireAuth, perUser(10), async (req, res, next) => {
  try {
    const body = createSchema.parse(req.body);

    // Clip-count gate: tiers above 1-5 are a paid-plan/admin feature.
    if (body.clip_count_tier !== "1-5") {
      if (!(await isProOrAdmin(req.user.id, req.user.email))) {
        return res.status(403).json({
          error:
            "More than 5 clips per video needs a Pro subscription — upgrade your plan or pick 1-5 clips.",
        });
      }
    }

    // Credit gate: block new work when the user is out of credits.
    // (Monthly plan allotments are applied first when due.)
    await ensureMonthlyCredits(req.user.id);
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("credits_remaining")
      .eq("id", req.user.id)
      .single();
    if (!profile || Number(profile.credits_remaining) <= 0) {
      return res
        .status(402)
        .json({ error: "Out of credits — upgrade your plan to keep forging clips." });
    }

    // Uploads must reference a file in the caller's own source-videos folder
    // (never another user's) and must actually exist — the worker downloads
    // whatever path is stored here with the service role.
    if (body.source_type === "upload") {
      const path = body.storage_path;
      if (!isOwnPath(path, req.user.id)) {
        return res.status(400).json({ error: "Invalid upload path" });
      }
      // Legacy split-upload manifests are tiny JSON — the size cap applies to
      // the actual video object only.
      if (!path.endsWith("/manifest.json")) {
        const size = await objectSize(`source-videos/${path}`);
        if (size == null) {
          return res
            .status(400)
            .json({ error: "Uploaded video not found — try uploading again" });
        }
        if (size > MAX_UPLOAD_BYTES) {
          await r2Remove([`source-videos/${path}`]).catch(() => {});
          return res.status(413).json({
            error:
              "This video is larger than the 1 GB upload limit. Trim it down, or compress it to a lower bitrate and try again.",
          });
        }
      } else {
        // The worker reads the manifest into memory, so a huge "manifest" would
        // crash it. A real one lists about 26 parts. It also adds up the parts.
        const size = await objectSize(`source-videos/${path}`);
        if (size == null || size > MAX_MANIFEST_BYTES) {
          return res
            .status(400)
            .json({ error: "Uploaded video not found — try uploading again" });
        }
      }
    }

    const { data: project, error } = await supabaseAdmin
      .from("projects")
      .insert({
        user_id: req.user.id,
        title: body.title ?? null,
        source_url: body.source_url ?? null,
        source_type: body.source_type,
        project_mode: body.mode,
        original_video_path: body.storage_path ?? null,
        rights_confirmed_at: body.rights_confirmed ? new Date().toISOString() : null,
        status: "pending",
        clip_length_pref: body.clip_length_pref,
        clip_count_tier: body.clip_count_tier,
        style_prefs: body.style_prefs ?? [],
        niche: body.niche ?? "auto",
        language: body.language,
        broll_enabled: body.broll_enabled,
        music_url: body.music_url ?? null,
        music_title: body.music_title ?? null,
        music_artist: body.music_artist ?? null,
        music_mood: body.music_mood ?? null,
        caption_style: body.caption_style,
        caption_font: body.caption_font,
        caption_color: body.caption_color,
        caption_stroke: body.caption_stroke,
        caption_stroke_color: body.caption_stroke_color,
        caption_stroke_size: body.caption_stroke_size,
        caption_shadow: body.caption_shadow,
        caption_shadow_color: body.caption_shadow_color,
        caption_shadow_size: body.caption_shadow_size,
        video_fit: body.video_fit,
        video_background_blur: body.video_background_blur,
        video_reframe: body.video_reframe,
        show_hook: body.show_hook,
        caption_highlight: body.caption_highlight,
        caption_emoji: body.caption_emoji,
      })
      .select("*")
      .single();
    if (error) throw error;

    // Uploads go straight to transcription; URLs start with download.
    const firstStage = body.source_type === "upload" ? "transcribe" : "download";
    const jobRowId = await insertJobRow(project.id, firstStage);
    await enqueuePipeline(firstStage, { projectId: project.id, jobRowId });

    res.status(201).json({ project });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.issues[0]?.message ?? "Invalid body" });
    }
    next(err);
  }
});

/**
 * Clip count and cover (best clip with a thumbnail, as a short-lived signed
 * URL) for every project card, from ONE read of the projects' clips. This
 * used to read every clip twice per list load: once for the `clips(count)`
 * embed and once more here for covers. Cover failures are swallowed: a
 * missing cover must never break the project list.
 */
async function projectStats(projects, userId) {
  const counts = new Map();
  const covers = new Map();
  const ids = projects.map((p) => p.id).filter(Boolean);
  const best = new Map();
  for (let i = 0; i < ids.length; i += 30) {
    const { data: clips, error } = await supabaseAdmin
      .from("clips")
      .select("id, project_id, virality_score, thumbnail_path")
      .in("project_id", ids.slice(i, i + 30));
    if (error) throw error;
    for (const c of clips ?? []) {
      counts.set(c.project_id, (counts.get(c.project_id) ?? 0) + 1);
      // Only sign paths inside the caller's own folder.
      if (typeof c.thumbnail_path !== "string" || !c.thumbnail_path.startsWith(`${userId}/`)) continue;
      const cur = best.get(c.project_id);
      if (!cur || (c.virality_score ?? -1) > (cur.virality_score ?? -1)) best.set(c.project_id, c);
    }
  }
  try {
    await Promise.all(
      [...best.values()].map(async (c) => {
        const url = await presignGet(r2Key("assets", c.thumbnail_path), 60 * 60).catch(() => null);
        if (url) {
          covers.set(c.project_id, {
            clip_id: c.id,
            thumbnail_url: url,
            score: c.virality_score != null ? Math.round(c.virality_score) : null,
          });
        }
      })
    );
  } catch (err) {
    console.warn("[projects] cover lookup failed:", err?.message ?? err);
  }
  return { counts, covers };
}

// The list is polled by the notification bell and the mobile app and loaded
// by the dashboard at the same moment; serve those from one read.
const PROJECT_LIST_TTL_MS = 20_000;
// Progress polls read only the project document while nothing changed;
// clips and jobs are re-read when the change stamp moves, or at least this often.
const PROJECT_DETAIL_MAX_AGE_MS = 60_000;

router.get("/api/projects", requireAuth, async (req, res, next) => {
  try {
    const userId = req.user.id;
    const body = await cached(userId, "projects:list", PROJECT_LIST_TTL_MS, async () => {
      const { data, error } = await supabaseAdmin
        .from("projects")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      const { counts, covers } = await projectStats(data ?? [], userId);
      return {
        projects: (data ?? []).map((p) => ({
          ...p,
          clips: [{ count: counts.get(p.id) ?? 0 }],
          cover: covers.get(p.id) ?? null,
        })),
      };
    });
    res.json(body);
  } catch (err) {
    next(err);
  }
});

router.get("/api/projects/:id", requireAuth, async (req, res, next) => {
  try {
    const userId = req.user.id;
    const projectId = req.params.id;
    // One document read answers most progress polls: if the project's change
    // stamp hasn't moved, its clips and jobs haven't either.
    const { data: head, error: headError } = await supabaseAdmin
      .from("projects")
      .select("*")
      .eq("id", projectId)
      .eq("user_id", userId)
      .single();
    if (headError || !head) return res.status(404).json({ error: "Project not found" });
    const stamp = `${head.updated_at ?? ""}|${head.activity_at ?? ""}`;
    const hit = getProjectDetail(projectId, userId, stamp, PROJECT_DETAIL_MAX_AGE_MS);
    if (hit) return res.json({ project: { ...head, clips: hit.clips, jobs: hit.jobs } });

    const { data: project, error } = await supabaseAdmin
      .from("projects")
      .select("*, clips(*), jobs(*)")
      .eq("id", projectId)
      .eq("user_id", userId)
      .single();
    if (error) return res.status(404).json({ error: "Project not found" });
    // A clip row that names this project but belongs to someone else isn't part of it.
    project.clips = (project.clips ?? []).filter((c) => c.user_id === userId);
    const freshStamp = `${project.updated_at ?? ""}|${project.activity_at ?? ""}`;
    setProjectDetail(projectId, userId, freshStamp, project.clips ?? [], project.jobs ?? []);
    res.json({ project });
  } catch (err) {
    next(err);
  }
});

/** Manually set the project's background music (free — no AI, no credits).
 *  Two sources: a Jamendo search result (music_url) or the user's own MP3
 *  already uploaded to the user-uploads bucket (music_storage_path). */
router.post("/api/projects/:id/music", requireAuth, async (req, res, next) => {
  try {
    const trackSchema = z.union([
      z.object({
        music_url: z
          .string()
          .url()
          .refine(isJamendoUrl),
        music_title: z.string().trim().min(1).max(200),
        music_artist: z.string().trim().max(200).optional(),
        music_mood: z.enum(MUSIC_MOODS),
      }),
      z.object({
        music_storage_path: z
          .string()
          .min(1)
          .refine((p) => isOwnPath(p, req.user.id, "music/"), {
            message: "Invalid music file",
          }),
        music_title: z.string().trim().min(1).max(200),
        music_artist: z.string().trim().max(200).optional(),
        music_mood: z.enum(MUSIC_MOODS),
      }),
    ]);
    const body = trackSchema.parse(req.body);

    // Uploaded tracks must actually exist and belong to the caller.
    if ("music_storage_path" in body) {
      const problem = await uploadProblem(`user-uploads/${body.music_storage_path}`, "music");
      if (problem) return res.status(400).json({ error: problem });
    }

    const { data: project, error: projectError } = await supabaseAdmin
      .from("projects")
      .select("id")
      .eq("id", req.params.id)
      .eq("user_id", req.user.id)
      .single();
    if (projectError || !project) return res.status(404).json({ error: "Project not found" });

    const { data: updated, error } = await supabaseAdmin
      .from("projects")
      .update({
        music_url: body.music_url ?? null,
        music_storage_path: body.music_storage_path ?? null,
        music_title: body.music_title,
        music_artist: body.music_artist ?? null,
        music_mood: body.music_mood,
      })
      .eq("id", project.id)
      .select("id, music_url, music_storage_path, music_title, music_artist, music_mood")
      .single();
    if (error) throw error;
    res.json({ music: updated });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: "Invalid music track" });
    }
    next(err);
  }
});

/**
 * Delete a project and everything it owns: R2 objects (best effort) and the
 * Firestore rows for its clips, jobs and scheduled posts. Firestore has no
 * cascading deletes, so each child collection is cleared explicitly.
 * Returns false when the project doesn't exist or isn't the user's.
 */
export async function deleteProjectCompletely(projectId, userId) {
  const [{ data: project }, { data: clips }] = await Promise.all([
    supabaseAdmin
      .from("projects")
      .select("original_video_path, music_storage_path")
      .eq("id", projectId)
      .eq("user_id", userId)
      .single(),
    supabaseAdmin
      .from("clips")
      .select("id, raw_clip_path, srt_path, storage_path, thumbnail_path, broll_json")
      .eq("project_id", projectId)
      .eq("user_id", userId),
  ]);
  if (!project) return false;

  // Split uploads live as part-N files under a folder next to manifest.json
  // — remove the whole folder, not just the manifest.
  let sourcePaths = [project.original_video_path];
  if (isOwnPath(project.original_video_path, userId) && project.original_video_path.endsWith("/manifest.json")) {
    const folder = project.original_video_path.split("/").slice(0, -1).join("/");
    const keys = await listByPrefix(`source-videos/${folder}/`).catch(() => []);
    if (keys.length) {
      sourcePaths = keys.map((k) => k.replace(/^source-videos\//, ""));
    }
  }

  // B-roll segments the user uploaded live in user-uploads, referenced as
  // "storage:user-uploads/<path>" inside clips.broll_json; the project's
  // uploaded music track lives there too.
  const uploadPaths = (clips ?? []).flatMap((c) =>
    (Array.isArray(c.broll_json) ? c.broll_json : [])
      .map((b) => String(b?.src ?? "").match(/^storage:user-uploads\/(.+)$/)?.[1])
      .filter(Boolean)
  );
  if (project.music_storage_path) uploadPaths.push(project.music_storage_path);

  const byBucket = {
    "source-videos": sourcePaths,
    clips: (clips ?? []).flatMap((c) => [c.raw_clip_path, c.srt_path, c.storage_path]),
    assets: (clips ?? []).map((c) => c.thumbnail_path),
    "user-uploads": uploadPaths,
  };
  const keys = Object.entries(byBucket).flatMap(([bucket, paths]) =>
    // Only ever delete inside the owner's folder, whatever the rows say.
    paths.filter((p) => isOwnPath(p, userId)).map((p) => `${bucket}/${p}`)
  );
  // Parts of a transcript saved while the video was still being processed.
  keys.push(...(await listByPrefix(`stt-progress/${projectId}/`).catch(() => [])));
  await r2Remove(keys).catch(() => {});

  // Children first, so a failure part-way never leaves clips without a
  // project that could still be found and retried.
  const clipIds = (clips ?? []).map((c) => c.id);
  for (let i = 0; i < clipIds.length; i += 30) {
    const { error } = await supabaseAdmin
      .from("scheduled_posts")
      .delete()
      .in("clip_id", clipIds.slice(i, i + 30));
    if (error) throw error;
  }
  for (const table of ["jobs", "clips"]) {
    const { error } = await supabaseAdmin.from(table).delete().eq("project_id", projectId);
    if (error) throw error;
  }
  const { error } = await supabaseAdmin
    .from("projects")
    .delete()
    .eq("id", projectId)
    .eq("user_id", userId);
  if (error) throw error;
  return true;
}

router.delete("/api/projects/:id", requireAuth, async (req, res, next) => {
  try {
    const found = await deleteProjectCompletely(req.params.id, req.user.id);
    if (!found) return res.status(404).json({ error: "Project not found" });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

const transcriptFormatSchema = z.enum(["md", "pdf", "docx"]);

/**
 * Download the project's transcript as a file. Transcript-only projects are
 * the main consumer, but any transcribed project can use it.
 *   ?format=md   → text/markdown
 *   ?format=pdf  → application/pdf (pdfkit)
 *   ?format=docx → Word document (docx)
 */
router.get("/api/projects/:id/transcript", requireAuth, perUser(20), async (req, res, next) => {
  try {
    const format = transcriptFormatSchema.parse(String(req.query.format ?? "md"));

    const { data: project, error: projectError } = await supabaseAdmin
      .from("projects")
      .select("id, user_id, title, created_at, duration_seconds, transcript_json")
      .eq("id", req.params.id)
      .eq("user_id", req.user.id)
      .single();
    if (projectError || !project) return res.status(404).json({ error: "Project not found" });
    if (!project.transcript_json) {
      return res.status(409).json({ error: "This project has no transcript yet." });
    }

    const filename = transcriptFilename(project, format);
    const disposition = `attachment; filename="${filename}"`;

    if (format === "md") {
      res.setHeader("Content-Type", "text/markdown; charset=utf-8");
      res.setHeader("Content-Disposition", disposition);
      return res.send(buildMarkdown(project));
    }

    let buffer;
    if (format === "pdf") {
      buffer = await buildPdf(project);
      res.setHeader("Content-Type", "application/pdf");
    } else {
      buffer = await buildDocx(project);
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      );
    }
    res.setHeader("Content-Disposition", disposition);
    res.setHeader("Content-Length", buffer.length);
    return res.send(buffer);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: "format must be md, pdf or docx" });
    }
    next(err);
  }
});

export default router;
