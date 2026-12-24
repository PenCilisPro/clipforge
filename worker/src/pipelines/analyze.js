import { supabaseAdmin } from "../lib/supabase.js";
import { setJobStatus, insertJobRow } from "../lib/jobs.js";
import { detectViralClips } from "../lib/clipIntel.js";
import { enqueuePipeline } from "../lib/queues.js";
import { env } from "../lib/env.js";
import { fontForText } from "../lib/captions.js";
import { planCaptionMarks, spokenText } from "../lib/captionMarks.js";

/**
 * Stage 3 — analyze.
 * Sends the transcript to z.ai (GLM), persists one `clips` row per suggested
 * segment, and enqueues a render job for each clip.
 *
 * If the AI can't pick clips, the project fails and its credits go back. It
 * never invents clips: evenly spaced cuts with made-up scores look like a
 * result and cost the user money.
 */
/** User-chosen clip-count tier → upper bound handed to viral selection. */
const CLIP_COUNT_MAX = { "1-5": 5, "6-10": 10, "11-15": 15 };

export async function processAnalyze(job) {
  const { projectId, jobRowId } = job.data;

  try {
    await setJobStatus(jobRowId, "active");

    const { data: project, error } = await supabaseAdmin
      .from("projects")
      .select(
        `id, transcript_json, duration_seconds, clip_length_pref, clip_count_tier,
         style_prefs, niche,
         caption_style, caption_font, caption_color, caption_stroke,
         caption_stroke_color, caption_stroke_size, caption_shadow,
         caption_shadow_color, caption_shadow_size, caption_highlight, caption_emoji,
         video_fit, video_background_blur`
      )
      .eq("id", projectId)
      .single();
    if (error || !project) throw new Error(`Project ${projectId} not found`);
    if (!project.transcript_json) throw new Error("No transcript — transcribe must run first");

    // Project-level caption defaults (chosen on the New Project page) are
    // seeded onto every clip so the whole project renders consistently.
    const captionDefaults = {
      caption_style: project.caption_style ?? "karaoke",
      caption_font: project.caption_font ?? "anton",
      caption_color: project.caption_color ?? "#ffffff",
      caption_stroke: project.caption_stroke ?? false,
      caption_stroke_color: project.caption_stroke_color ?? "#000000",
      caption_stroke_size: project.caption_stroke_size ?? 4,
      caption_shadow: project.caption_shadow ?? false,
      caption_shadow_color: project.caption_shadow_color ?? "#000000",
      caption_shadow_size: project.caption_shadow_size ?? 6,
      // 9:16 layout for landscape sources (cover = zoomed fill, contain =
      // full frame over a blurred zoomed background, toggleable per clip).
      video_fit: project.video_fit === "contain" ? "contain" : "cover",
      video_background_blur: project.video_background_blur ?? true,
    };

    if (project.transcript_json.language === "th") {
      captionDefaults.caption_font = fontForText(captionDefaults.caption_font, project.transcript_json.transcript);
    }

    const durationSeconds = Number(project.duration_seconds ?? 0);
    const clipLengthPref = project.clip_length_pref ?? "ai_optimized";

    // An earlier try got as far as saving clips: finish that, don't pick again.
    const earlier = await clipsWithoutRender(projectId);
    if (earlier) {
      await queueRenders(projectId, earlier);
      await setJobStatus(jobRowId, "completed");
      job.log(`Queued ${earlier.length} clips saved by an earlier try`);
      return { projectId, clipIds: earlier };
    }

    if (!env.zaiApiKey) {
      throw pickingError("ZAI_API_KEY is not configured", { retry: false });
    }
    console.log(`[analyze] clip intelligence via ${env.zaiModel} @ ${env.zaiBaseUrl}`);

    let suggestions;
    try {
      suggestions = await detectViralClips({
        transcriptJson: project.transcript_json,
        durationSeconds,
        maxClips: CLIP_COUNT_MAX[project.clip_count_tier] ?? env.maxClips,
        clipLengthPref,
        stylePrefs: project.style_prefs ?? [],
        niche: project.niche && project.niche !== "auto" ? project.niche : null,
      });
    } catch (err) {
      const why = err.message;
      job.log(`Clip picking failed: ${why}`);
      // err.diagnostics means the AI answered and nothing passed. If it also
      // choked on some of the calls, that verdict is only half a verdict.
      const judged = err.diagnostics;
      if (judged && judged.judgeErrors.length === 0 && judged.finderErrors.length === 0) {
        throw pickingError(why, {
          retry: false,
          userMessage: "We went through the whole video and didn't find a moment strong enough to stand alone as a clip.",
        });
      }
      throw pickingError(why); // the queue tries again, twice
    }

    // Persist clip rows. Fetch the owner once — the per-insert lookup was an
    // N+1 (one extra DB round trip per clip on the smallest CPU tier).
    const marks = await planCaptionMarks(
      suggestions.map((s) => ({ text: spokenText(project.transcript_json, s.start, s.end, s.intel_json?.edit?.segments) })),
      {
        // Projects made before these switches existed have neither field.
        highlight: project.caption_highlight ?? true,
        emoji: project.caption_emoji ?? true,
        log: (msg) => job.log(msg),
      }
    );
    const clipRows = [];
    const projectUserId = await getProjectUser(projectId);
    for (const [i, suggestion] of suggestions.entries()) {
      // Multi-moment clips: surface the merge on the dashboard — the edit
      // list's scene count is how many distinct moments the clip is built
      // from (1 = contiguous, >1 = the scout merged moments together).
      const sceneCount = Number(suggestion.intel_json?.edit?.scene_count ?? 0);
      const mergeTag = sceneCount > 1 ? `[built from ${sceneCount} moments] ` : "";
      const { data: clipRow, error: insertError } = await supabaseAdmin
        .from("clips")
        .insert({
          project_id: projectId,
          user_id: projectUserId,
          title: suggestion.title,
          hook_text: suggestion.hook,
          start_time: suggestion.start,
          end_time: suggestion.end,
          virality_score: suggestion.virality_score,
          reason: `${mergeTag}${suggestion.reason ?? ""}`.trim(),
          hashtags: suggestion.hashtags,
          // Full Clip Intelligence rubric (scores/penalties/hook_type/risks)
          // stored for the tuning loop — compare against real view data later.
          intel_json: suggestion.intel_json ?? null,
          status: "queued",
          // Firestore can't query absent fields with == null (Postgres NULL
          // semantics did), so recovery.js's stranded-clip query needs these
          // to exist as explicit nulls on every clip row.
          storage_path: null,
          render_id: null,
          render_provider: null,
          shotstack_render_id: null,
          render_submitted_at: null,
          caption_marks: marks[i],
          ...captionDefaults,
        })
        .select("id")
        .single();
      if (insertError) throw insertError;
      clipRows.push(clipRow.id);
    }

    await queueRenders(projectId, clipRows);

    await setJobStatus(jobRowId, "completed");
    job.log(`Created ${clipRows.length} clips`);
    return { projectId, clipIds: clipRows };
  } catch (error) {
    // The worker records the failure and returns the credits (src/index.js).
    console.error(`[analyze ${projectId}] ${error.message}`);
    throw error;
  }
}

/** Enqueue a render job per clip. */
async function queueRenders(projectId, clipIds) {
  for (const clipId of clipIds) {
    const jobRowId = await insertJobRow(projectId, "render", clipId);
    try {
      await enqueuePipeline("render", { projectId, clipId, jobRowId });
    } catch (err) {
      await setJobStatus(jobRowId, "failed", err.message); // the next try queues this clip again
      throw err;
    }
  }
}

/** Saved clips that have no render job yet, or null when no clip was saved. */
async function clipsWithoutRender(projectId) {
  const { data: clips, error } = await supabaseAdmin.from("clips").select("id").eq("project_id", projectId);
  if (error) throw error;
  if (!clips?.length) return null;
  const { data: jobs, error: jobsError } = await supabaseAdmin
    .from("jobs")
    .select("clip_id, status")
    .eq("project_id", projectId)
    .eq("job_type", "render");
  if (jobsError) throw jobsError;
  const queued = new Set((jobs ?? []).filter((j) => j.status !== "failed").map((j) => j.clip_id));
  return clips.map((c) => c.id).filter((id) => !queued.has(id));
}

/** The technical reason goes to the job and the logs, the plain one to the user. */
function pickingError(reason, { retry = true, userMessage } = {}) {
  const err = new Error(`AI clip picking failed: ${reason}`);
  err.userMessage = userMessage ?? "The AI couldn't pick clips from this video, so no clips were made.";
  err.unrecoverable = !retry;
  return err;
}

async function getProjectUser(projectId) {
  const { data } = await supabaseAdmin
    .from("projects")
    .select("user_id")
    .eq("id", projectId)
    .single();
  return data?.user_id;
}
