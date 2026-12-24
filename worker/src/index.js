import { DelayedError, UnrecoverableError, Worker } from "bullmq";
import IORedis from "ioredis";

import { env, warnMissing } from "./lib/env.js";
import { onJobCompleted, onJobFailed, processAlertJob } from "./lib/alerts.js";
import { ensureTmpDir, sweepTmpDir } from "./lib/ffmpeg.js";
import { processDownload } from "./pipelines/download.js";
import { clearProgress, processTranscribe } from "./pipelines/transcribe.js";
import { processAnalyze } from "./pipelines/analyze.js";
import { processRender } from "./pipelines/render.js";
import { processFinalize } from "./pipelines/finalize.js";
import { processPublish } from "./publish/index.js";
import { startRecovery } from "./lib/recovery.js";
import { isFinalAttempt, recordStageFailure, setJobWaiting } from "./lib/jobs.js";
import { FreeLimitError } from "./lib/stt.js";

warnMissing();

const connection = new IORedis(env.redisUrl, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});

const STAGES = {
  download: processDownload,
  transcribe: processTranscribe,
  analyze: processAnalyze,
  render: processRender,
  finalize: processFinalize,
};

// Hard ceiling per pipeline job. Without it a silently hung stage (network
// stall, zombie child process) pins a concurrency slot forever and the whole
// queue deadlocks — recovery.js skips clips that BullMQ still considers live.
const JOB_TIMEOUT_MS = Number(process.env.JOB_TIMEOUT_MS) || 40 * 60 * 1000;

// Transcription is the one stage whose work scales with source length: one
// audio pass plus one request per two minutes of speech. A multi-hour video
// legitimately outlasts the default ceiling, so it gets its own limit.
const TRANSCRIBE_TIMEOUT_MS =
  Number(process.env.TRANSCRIBE_TIMEOUT_MS) || 120 * 60 * 1000;

function withTimeout(stage, timeoutMs) {
  return async (job) => {
    const abort = new AbortController();
    return Promise.race([
      stage(job, { signal: abort.signal }),
      new Promise((_, reject) => {
        const timer = setTimeout(() => {
          reject(new Error(`${job.name} (${job.id}) timed out after ${Math.round(timeoutMs / 60000)} min`));
          abort.abort();
        }, timeoutMs);
        if (typeof timer.unref === "function") timer.unref();
      }),
    ]);
  };
}

// Stages that own the project's fate. Render and finalize work on one clip and
// settle the project through reconcileProjectDone instead.
const PROJECT_STAGES = new Set(["download", "transcribe", "analyze"]);

/** Decide what an error means for the project, then hand it back to BullMQ. */
async function settleFailure(job, token, error) {
  if (error instanceof FreeLimitError) {
    // Not a failure and not a try: come back when the allowance resets.
    await setJobWaiting(job.data.jobRowId, error.retryAt);
    await job.moveToDelayed(error.retryAt, token);
    console.log(`[worker] ⏸ ${job.name} (${job.id}) waits until ${new Date(error.retryAt).toISOString()}: ${error.message}`);
    throw new DelayedError();
  }
  if (PROJECT_STAGES.has(job.name)) {
    await recordStageFailure(job, error);
    if (isFinalAttempt(job, error)) await clearProgress(job.data.projectId);
  }
  throw error.unrecoverable ? new UnrecoverableError(error.message) : error;
}

const pipelineWorker = new Worker(
  "clipforge-pipeline",
  async (job, token) => {
    const stage = STAGES[job.name];
    if (!stage) throw new Error(`Unknown pipeline stage: ${job.name}`);
    console.log(`[worker] ▶ ${job.name} (${job.id})`);
    const timeoutMs = job.name === "transcribe" ? TRANSCRIBE_TIMEOUT_MS : JOB_TIMEOUT_MS;
    const result = await withTimeout(stage, timeoutMs)(job).catch((error) => settleFailure(job, token, error));
    console.log(`[worker] ✓ ${job.name} (${job.id})`);
    return result;
  },
  {
    connection,
    concurrency: env.concurrency,
    lockDuration: 10 * 60 * 1000, // renders are slow; hold the lock generously
    stalledInterval: 60 * 1000,
    maxStalledCount: 2,
  }
);

// Sequential uploads: publishing streams clip bytes to Google/Meta/TikTok,
// and parallel duplex streams multiply the worker's socket buffers and CPU
// on a 0.2 vCPU / 512 MB service. Publishing later is free; OOM is not.
const publishingWorker = new Worker("clipforge-publishing", processPublish, {
  connection,
  concurrency: 1,
});

const alertsWorker = new Worker("clipforge-alerts", processAlertJob, { connection });
pipelineWorker.on("completed", onJobCompleted);
pipelineWorker.on("failed", onJobFailed);

for (const worker of [pipelineWorker, publishingWorker, alertsWorker]) {
  worker.on("failed", (job, err) => {
    console.error(`[worker] ✗ ${job?.name} (${job?.id}): ${err.message}`);
  });
  worker.on("error", (err) => {
    console.error(`[worker] worker error:`, err.message);
  });
}

// Ephemeral disk is ~1 GiB and the worker supervise-loop restarts in place,
// so a crashed job's leftovers persist — clear them before taking new work.
await ensureTmpDir();
await sweepTmpDir();
startRecovery();

console.log(
  `[worker] ClipForge worker ready — pipeline concurrency ${env.concurrency}, max ${env.maxClips} clips/video`
);

async function shutdown(signal) {
  console.log(`[worker] ${signal} received — closing workers…`);
  await Promise.allSettled([pipelineWorker.close(), publishingWorker.close(), alertsWorker.close()]);
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
