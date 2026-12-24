import { supabaseAdmin } from "./supabase.js";
import { pipelineQueue } from "./queues.js";
import { reconcileProjectDone } from "./jobs.js";
import { pushKeys, sendPush } from "./webpush.js";

/**
 * "Your clips are ready" and "a video failed" alerts, sent to every browser
 * the owner turned alerts on in (push_devices).
 *
 * An alert goes out when a project's last queued job is over, never from a
 * failed try that will run again. That costs about five database reads per
 * finished video, plus one per finished clip; nothing polls.
 *
 * Nothing exported here throws, except processAlertJob: an alert that can't
 * be sent must never disturb the pipeline.
 */

/** Did this finished job do something that can complete its project? */
function endsProject(name, result) {
  if (result?.alreadyFinalized || result?.skipped) return false;
  if (name === "finalize") return true;
  if (name === "render") return !result?.awaitingWebhook;
  return name === "transcribe" && result?.transcriptOnly === true;
}

// Projects with an alert to send once nothing of theirs is left in the queue.
const owed = new Set();

/** The pipeline worker calls these for every job that completed or failed. */
export async function onJobCompleted(job, result) {
  const { projectId } = job.data;
  if (endsProject(job.name, result) || owed.has(projectId)) await alertProject(projectId);
}
export async function onJobFailed(job) {
  // BullMQ sets finishedOn only when it won't try the job again.
  if (job?.finishedOn) await alertProject(job.data.projectId);
}

/** Alert the owner if the project is over. Safe to call at any time. */
export async function alertProject(projectId) {
  if (!projectId) return;
  owed.add(projectId);
  await sendIfOver(projectId).catch((err) => console.error(`[alerts] project ${projectId}:`, err.message));
}

async function sendIfOver(projectId) {
  const queued = await pipelineQueue.getJobs(["active", "waiting", "delayed", "prioritized", "paused"]);
  // Something is still to come (another clip, another try): that job's end
  // brings us back here.
  if (queued.some((j) => j?.data?.projectId === projectId)) return;
  if (!owed.delete(projectId)) return; // two jobs ended together: one alert

  const { data: project } = await supabaseAdmin
    .from("projects")
    .select("user_id, title, status, project_mode")
    .eq("id", projectId)
    .maybeSingle();
  if (!project || (project.status !== "done" && project.status !== "failed")) return;

  const devices = await devicesWhere("user_id", project.user_id);
  if (!devices.length) return;

  const withClips = project.status === "done" && project.project_mode !== "transcript";
  const [ready, failed] = withClips
    ? await Promise.all([countClips(projectId, "ready"), countClips(projectId, "failed")])
    : [0, 0];
  await sendAll(devices, { ...projectMessage(project, ready, failed), url: `/dashboard/projects/${projectId}`, tag: projectId });
}

async function countClips(projectId, status) {
  const { count } = await supabaseAdmin
    .from("clips")
    .select("id", { count: "exact", head: true })
    .eq("project_id", projectId)
    .eq("status", status);
  return count ?? 0;
}

export function projectMessage(project, ready = 0, failed = 0) {
  // Shown on lock screens, so keep it to one short line each.
  const name = String(project.title ?? "").trim().slice(0, 80) || "Your video";
  if (project.status === "failed") {
    return { title: "A video failed", body: `${name}: no clips were made. Open it to see why.` };
  }
  if (project.project_mode === "transcript") {
    return { title: "Your transcript is ready", body: name };
  }
  // An edit that failed leaves the other clips ready, so always say both.
  const lost = failed ? `, ${failed} failed` : "";
  return {
    title: ready === 1 ? "Your clip is ready" : "Your clips are ready",
    body: `${name}: ${ready} ${ready === 1 ? "clip" : "clips"} to watch${lost}.`,
  };
}

/**
 * Alert jobs that the API queues:
 *   settle  a render service reported a failed clip, so the project may be over
 *   test    the user just turned alerts on, or asked for a test
 */
export async function processAlertJob(job) {
  if (job.name === "settle") {
    await reconcileProjectDone(job.data.projectId);
    await alertProject(job.data.projectId);
  } else if (job.name === "test") {
    await sendAll(await devicesWhere("id", job.data.deviceId), {
      title: "Alerts are on",
      body: "ClipForge will tell you here when your clips are ready or a video fails.",
      url: "/dashboard",
      tag: "test",
    });
  }
}

async function devicesWhere(column, value) {
  const { data, error } = await supabaseAdmin
    .from("push_devices")
    .select("id, endpoint, p256dh, auth")
    .eq(column, value)
    .limit(20);
  if (error) throw new Error(`could not read push_devices: ${error.message}`);
  return data ?? [];
}

async function sendAll(devices, message) {
  const keys = pushKeys();
  if (!keys) {
    console.warn("[alerts] not sent: ENCRYPTION_KEY is not set to a real value");
    return;
  }
  const results = await Promise.all(devices.map((device) => sendOne(device, message, keys)));
  console.log(`[alerts] "${message.title}" reached ${results.filter(Boolean).length} of ${devices.length} device(s)`);
}

const RETRY_MS = 3000;

async function sendOne(device, message, keys, retry = true) {
  let problem;
  try {
    const status = await sendPush(device, message, keys);
    if (status >= 200 && status < 300) return true;
    if (status === 404 || status === 410) {
      // The browser dropped this address: alerts were turned off there.
      const { error } = await supabaseAdmin.from("push_devices").delete().eq("id", device.id);
      if (error) console.error(`[alerts] could not remove device ${device.id}:`, error.message);
      return false;
    }
    problem = `HTTP ${status}`;
    if (status !== 429 && status < 500) retry = false; // sending the same again won't help
  } catch (err) {
    problem = err.cause?.message ?? err.message;
  }
  if (retry) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    return sendOne(device, message, keys, false);
  }
  console.error(`[alerts] ${new URL(device.endpoint).hostname}: ${problem}`);
  return false;
}
