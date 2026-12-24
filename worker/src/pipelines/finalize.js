import { supabaseAdmin } from "../lib/supabase.js";
import { uploadFile as r2UploadFile, remove as r2Remove } from "../lib/r2.js";
import { setJobStatus, reconcileProjectDone, isFinalAttempt } from "../lib/jobs.js";
import {
  ensureTmpDir,
  tmpPath,
  cleanup,
  generateThumbnail,
  assertDiskSpace,
} from "../lib/ffmpeg.js";
import { downloadRenderedClip } from "../lib/renderProvider.js";
import { streamConfigured, uploadToStream, deleteStreamVideo } from "../lib/stream.js";

/** Where the renderer put an automatic hook (% of height), carried on the URL. */
function hookYFrom(renderUrl) {
  const match = /[?&]hook_y=([\d.]+)/.exec(String(renderUrl ?? ""));
  const y = match ? Number(match[1]) : NaN;
  return Number.isFinite(y) && y >= 0 && y <= 100 ? y : null;
}

/**
 * Idempotent finalization: download the finished render from the render
 * provider's CDN and re-upload it to the Supabase `clips` bucket for
 * permanent ownership. Safe to run twice (webhook race with inline polling).
 */
export async function finalizeClip({ projectId, clipId, renderUrl, jobRowId = null }) {
  if (!clipId) throw new Error("finalizeClip requires clipId");

  const { data: clip } = await supabaseAdmin
    .from("clips")
    .select("id, user_id, storage_path, status, render_provider")
    .eq("id", clipId)
    .single();
  if (!clip) throw new Error(`Clip ${clipId} not found`);

  if (clip.storage_path) {
    // Already finalized — just make sure the dashboard is consistent.
    await reconcileProjectDone(projectId);
    if (jobRowId) await setJobStatus(jobRowId, "completed");
    return { clipId, alreadyFinalized: true };
  }

  await ensureTmpDir();
  // The rendered MP4 streams to disk before it is re-uploaded to R2. Reclaim
  // stale temp files and enforce a floor (256 MB) so a full disk fails with
  // a readable reason instead of a mid-stream write error. Final clips are
  // vertical 1080p and rarely exceed ~200 MB, so this blocks only genuinely
  // starved disks.
  await assertDiskSpace(256 * 1024 * 1024, { label: "finalized clip download" });
  const localFinal = tmpPath(`final-${clipId}.mp4`);

  // downloadRenderedClip host-allowlists the URL per provider (webhook-
  // provided, never trusted blindly) and streams the MP4 to disk. Dispatched
  // by the provider recorded at submit time so legacy clips keep working.
  await downloadRenderedClip(renderUrl, localFinal, clip.render_provider);

  const storagePath = `${clip.user_id}/${clipId}.mp4`;
  await r2UploadFile(`clips/${storagePath}`, localFinal, "video/mp4");
  const thumbnailPath = `${clip.user_id}/${clipId}.jpg`;
  const localThumbnail = tmpPath(`thumb-${clipId}.jpg`);
  let savedThumbnailPath = null;
  try {
    await generateThumbnail(localFinal, localThumbnail, 1);
    await r2UploadFile(`assets/${thumbnailPath}`, localThumbnail, "image/jpeg");
    savedThumbnailPath = thumbnailPath;
  } catch (err) {
    console.warn(`[finalize] thumbnail generation failed for clip ${clipId}: ${err.message}`);
  }

  // Mirror the finished MP4 into Cloudflare Stream for playback delivery
  // (adaptive HLS + CDN MP4 in the clip editor). R2 stays the source of
  // truth — if Stream isn't configured or the upload fails, the editor
  // transparently falls back to R2 presigned playback. Stale mirrors from a
  // previous render of this clip are deleted before the new upload.
  let streamUid = null;
  if (streamConfigured()) {
    const { data: prev } = await supabaseAdmin
      .from("clips")
      .select("stream_uid")
      .eq("id", clipId)
      .single();
    if (prev?.stream_uid) {
      try {
        await deleteStreamVideo(prev.stream_uid);
      } catch {
        // Best-effort — the new mirror replaces it as playback source anyway.
      }
    }
    try {
      const { uid } = await uploadToStream(localFinal, { name: `clipforge-${clipId}` });
      streamUid = uid;
    } catch (err) {
      console.warn(`[finalize] Stream mirror failed for clip ${clipId}: ${err.message}`);
    }
  }

  await supabaseAdmin.from("clips").update({
    storage_path: storagePath,
    thumbnail_path: savedThumbnailPath,
    status: "ready",
    error_message: null,
    // stream_uid=null marks "no mirror yet"; the backend lazily flips
    // stream_ready once Stream finishes processing (or just plays from R2).
    stream_uid: streamUid,
    stream_ready: false,
    ...(hookYFrom(renderUrl) != null ? { hook_auto_y: hookYFrom(renderUrl) } : {}),
  }).eq("id", clipId);
  await cleanup(localFinal, localThumbnail);

  // Older worker versions stored an intermediate raw clip for the old render
  // pipeline. Remove any such legacy object now that re-renders trim the
  // source at the render provider directly. Best-effort.
  const { data: rawClip } = await supabaseAdmin
    .from("clips")
    .select("raw_clip_path")
    .eq("id", clipId)
    .single();
  if (rawClip?.raw_clip_path?.startsWith(`${clip.user_id}/`)) {
    try {
      await r2Remove([`clips/${rawClip.raw_clip_path}`]);
    } catch {
      // Best-effort — never fail a finished clip over cleanup.
    }
  }

  await reconcileProjectDone(projectId);
  if (jobRowId) await setJobStatus(jobRowId, "completed");
  return { clipId, storagePath };
}

/**
 * BullMQ stage handler for the webhook-driven path.
 * If no jobRowId is provided, completes the clip's active render job row.
 */
export async function processFinalize(job) {
  const { projectId, clipId, renderUrl, jobRowId } = job.data;

  try {
    let rowId = jobRowId;
    if (!rowId) {
      const { data: activeRender } = await supabaseAdmin
        .from("jobs")
        .select("id")
        .eq("clip_id", clipId)
        .eq("job_type", "render")
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      rowId = activeRender?.id ?? null;
    }

    return await finalizeClip({ projectId, clipId, renderUrl, jobRowId: rowId });
  } catch (error) {
    // Another try is coming: leave the clip as it is (see render.js).
    if (!isFinalAttempt(job, error)) throw error;
    if (clipId) {
      await supabaseAdmin
        .from("clips")
        .update({ status: "failed", error_message: error.message })
        .eq("id", clipId);
    }
    if (jobRowId) await setJobStatus(jobRowId, "failed", error.message);
    await reconcileProjectDone(projectId);
    throw error;
  }
}
