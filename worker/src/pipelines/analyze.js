import { supabaseAdmin } from "../lib/supabase.js";
import { setJobStatus, setProjectStatus, insertJobRow } from "../lib/jobs.js";
import { detectViralClips } from "../lib/clipIntel.js";
import { enqueuePipeline } from "../lib/queues.js";
import { env } from "../lib/env.js";

/**
 * Stage 3 — analyze.
 * Sends the transcript to z.ai (GLM), persists one `clips` row per suggested
 * segment, and enqueues a render job for each clip.
 *
 * Fallback: if ZAI_API_KEY is not configured (or the provider errors), evenly
 * spaced sample clips are created so the rest of the pipeline (trim →
 * render → storage) remains testable end-to-end.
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
         caption_shadow_color, caption_shadow_size, video_fit, video_background_blur`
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

    const durationSeconds = Number(project.duration_seconds ?? 0);
    const clipLengthPref = project.clip_length_pref ?? "ai_optimized";

    // Diagnosability: when this stage degrades to placeholder sample clips
    // (their scores are the evenly spaced 60/65/70/… the dashboard shows),
    // the cause must be visible in the logs without spelunking. A missing
    // ZAI_API_KEY is the most common reason; provider truncation/rate
    // limits are the rest — chatComplete now reports both loudly.
    console.log(
      `[analyze] clip intelligence via ${env.zaiModel} @ ${env.zaiBaseUrl}` +
        (env.zaiApiKey
          ? ""
          : " — ZAI_API_KEY IS NOT SET: every video will get placeholder sample clips until it is configured")
    );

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
      // One retry — long-transcript calls occasionally time out or return
      // malformed JSON, and a second attempt usually succeeds.
      job.log(`AI viral selection failed (${err.message}) — retrying once`);
      try {
        suggestions = await detectViralClips({
          transcriptJson: project.transcript_json,
          durationSeconds,
          maxClips: CLIP_COUNT_MAX[project.clip_count_tier] ?? env.maxClips,
          clipLengthPref,
          stylePrefs: project.style_prefs ?? [],
          niche: project.niche && project.niche !== "auto" ? project.niche : null,
        });
      } catch (retryErr) {
        // AI selection is an enhancement, not a hard dependency — a missing,
        // unfunded, or erroring provider must not fail an otherwise complete
        // pipeline. Sample clips keep render/finalize productive.
        job.log(`AI viral selection failed twice (${retryErr.message}) — falling back to sample clips`);
        suggestions = buildSampleClips(
          durationSeconds,
          clipLengthPref,
          CLIP_COUNT_MAX[project.clip_count_tier] ?? env.maxClips,
          retryErr.message
        );
      }
    }

    // Persist clip rows. Fetch the owner once — the per-insert lookup was an
    // N+1 (one extra DB round trip per clip on the smallest CPU tier).
    const clipRows = [];
    const projectUserId = await getProjectUser(projectId);
    for (const suggestion of suggestions) {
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
          ...captionDefaults,
        })
        .select("id")
        .single();
      if (insertError) throw insertError;
      clipRows.push(clipRow.id);
    }

    // Enqueue a render job per clip
    for (const clipId of clipRows) {
      const renderJobRowId = await insertJobRow(projectId, "render", clipId);
      await enqueuePipeline("render", { projectId, clipId, jobRowId: renderJobRowId });
    }

    await setJobStatus(jobRowId, "completed");
    job.log(`Created ${clipRows.length} clips`);
    return { projectId, clipIds: clipRows };
  } catch (error) {
    await setJobStatus(jobRowId, "failed", error.message);
    await setProjectStatus(projectId, "failed", error.message);
    throw error;
  }
}

async function getProjectUser(projectId) {
  const { data } = await supabaseAdmin
    .from("projects")
    .select("user_id")
    .eq("id", projectId)
    .single();
  return data?.user_id;
}

const SAMPLE_CLIP_LENGTHS = {
  "10-14": 12,
  "15-30": 25,
  "31-45": 40,
  "60+": 70,
  ai_optimized: 35,
};

function buildSampleClips(durationSeconds, clipLengthPref = "ai_optimized", count = 3, failureReason = "") {
  const total = durationSeconds > 0 ? durationSeconds : 600;
  const len = SAMPLE_CLIP_LENGTHS[clipLengthPref] ?? 35;
  const margin = Math.min(30, total * 0.1);
  const usable = total - 2 * margin - len;
  const windows = [];
  for (let i = 0; i < count; i++) {
    const start = margin + (count === 1 ? usable / 2 : (usable * i) / (count - 1));
    const end = start + len;
    if (end <= total && end > start) windows.push([start, end]);
  }
  return windows
    .map(([start, end], i) => ({
      start,
      end,
      title: `Sample highlight ${i + 1}`,
      hook: "AI selection unavailable — evenly spaced placeholder highlight.",
      virality_score: 60 + i * 5,
      // The reason field is the only place a dashboard user can see WHY the
      // AI did not run — carry the real provider error, not a generic label.
      reason:
        "Placeholder clip — the AI did not analyze this video" +
        (failureReason ? ` (cause: ${failureReason})` : "") +
        ". Check the worker logs and the ZAI_API_KEY configuration.",
      hashtags: ["clipforge", "highlights"],
    }));
}
