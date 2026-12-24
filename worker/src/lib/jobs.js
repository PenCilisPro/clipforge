import { supabaseAdmin } from "./supabase.js";
import { refundProject, settleProject } from "./credits.js";

/**
 * Keep the public.jobs row (and therefore the dashboard) in sync with the
 * BullMQ job lifecycle.
 */
export async function setJobStatus(jobRowId, status, errorMessage = null) {
  if (!jobRowId) return;
  await supabaseAdmin
    .from("jobs")
    .update({ status, error_message: errorMessage })
    .eq("id", jobRowId);
}

export async function setProjectStatus(projectId, status, errorMessage = null) {
  const { error } = await supabaseAdmin
    .from("projects")
    .update({
      status,
      error_message: status === "failed" ? errorMessage : null,
    })
    .eq("id", projectId);
  if (error) console.error("[project-status]", error.message);
}

/**
 * Will BullMQ give up after this error? Until then a stage is only between
 * tries: nothing is shown as failed and no credits move.
 */
export function isFinalAttempt(job, error) {
  if (error?.unrecoverable) return true;
  return (job?.attemptsMade ?? 0) + 1 >= (job?.opts?.attempts ?? 1);
}

/**
 * The project is over and gave the user nothing: return what it cost, then
 * say so. If the refund can't be written this throws and the project is left
 * as it was, so recovery runs the stage again instead of losing the refund.
 */
export async function failProject(projectId, message) {
  const returned = await refundProject(projectId);
  const note = returned > 0 ? ` Your ${returned} credit${returned === 1 ? " was" : "s were"} returned.` : "";
  await setProjectStatus(projectId, "failed", `${String(message).trim()}${note}`);
}

/** Record a failed download, transcribe or analyze try on the job and project. */
export async function recordStageFailure(job, error) {
  const { projectId, jobRowId } = job.data;
  if (!isFinalAttempt(job, error)) {
    if (jobRowId) {
      await supabaseAdmin
        .from("jobs")
        .update({ status: "queued", error_message: null, waiting_until: null })
        .eq("id", jobRowId);
    }
    return;
  }
  // Clips already saved will still be rendered (recovery queues any that were
  // missed), so the project isn't over and there is nothing to return yet.
  const { data: clips, error: clipsError } = await supabaseAdmin
    .from("clips")
    .select("id")
    .eq("project_id", projectId)
    .limit(1);
  if (clipsError) throw clipsError;
  // The dashboard shows both messages; the technical one is in the worker log.
  const message = error.userMessage ?? error.message;
  if (clips?.length) await reconcileProjectDone(projectId);
  else await failProject(projectId, message);
  await setJobStatus(jobRowId, "failed", message);
}

/** Free transcription is used up: show when this one carries on by itself. */
export async function setJobWaiting(jobRowId, until) {
  if (!jobRowId) return;
  await supabaseAdmin
    .from("jobs")
    .update({ status: "queued", error_message: null, waiting_until: new Date(until).toISOString() })
    .eq("id", jobRowId);
}

export async function setClipStatus(clipId, fields) {
  const { error } = await supabaseAdmin
    .from("clips")
    .update(fields)
    .eq("id", clipId);
  if (error) console.error("[clip-status]", error.message);
}

/** Create the public.jobs row that tracks a BullMQ pipeline job in the dashboard. */
export async function insertJobRow(projectId, jobType, clipId = null) {
  const { data, error } = await supabaseAdmin
    .from("jobs")
    .insert({ project_id: projectId, clip_id: clipId, job_type: jobType, status: "queued" })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

/** Called after render/finalize so the project flips to done when all clips land. */
export async function reconcileProjectDone(projectId) {
  const { data: clips } = await supabaseAdmin
    .from("clips")
    .select("status")
    .eq("project_id", projectId);

  if (!clips || clips.length === 0) return;

  const anyReady = clips.some((c) => c.status === "ready");
  if (anyReady) await settleProject(projectId);

  const allDone = clips.every((c) => c.status === "ready" || c.status === "failed");
  if (allDone) {
    if (anyReady) await setProjectStatus(projectId, "done");
    else await failProject(projectId, "None of the clips could be rendered.");
  } else {
    await setProjectStatus(projectId, "processing");
  }
}
