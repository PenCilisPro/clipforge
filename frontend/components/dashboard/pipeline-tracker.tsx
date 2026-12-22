"use client";

import { CheckCircle2, Loader2, XCircle } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { PIPELINE_STAGES, type Clip, type Job, type ProjectMode, type ProjectStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * Shows the pipeline stages with live status derived from the jobs table.
 * Transcript-only projects only ever run download + transcribe.
 * When `clips` is provided, the render stage's slice of the progress bar is
 * the real fraction of clips that finished rendering — no invented +12%.
 */
export function PipelineTracker({
  jobs,
  projectStatus,
  mode = "clips",
  clips,
}: {
  jobs: Job[];
  projectStatus: ProjectStatus;
  mode?: ProjectMode;
  clips?: Clip[];
}) {
  const stages =
    mode === "transcript"
      ? PIPELINE_STAGES.filter((s) => s.key === "download" || s.key === "transcribe")
      : PIPELINE_STAGES;

  const stageState = stages.map((stage) => {
    const stageJobs = jobs.filter((job) => job.job_type === stage.key);
    const latest = stageJobs[stageJobs.length - 1];
    return {
      ...stage,
      status: latest?.status ?? "queued",
      error: latest?.error_message ?? null,
      waitingUntil:
        latest?.status === "queued" && latest.waiting_until && new Date(latest.waiting_until) > new Date()
          ? new Date(latest.waiting_until)
          : null,
    };
  });

  // Honest fraction: each stage contributes 1/N of the bar. The render stage
  // contributes its real per-clip completion ratio when clip data exists.
  const completed = stageState.filter((s) => s.status === "completed").length;
  const stageFraction = 100 / stageState.length;
  const renderFraction = (() => {
    if (!clips || clips.length === 0) return null;
    const done = clips.filter((c) => c.status === "ready").length;
    return (done / clips.length) * stageFraction;
  })();

  const progress =
    projectStatus === "done"
      ? 100
      : projectStatus === "failed"
        ? Math.max(5, completed * stageFraction)
        : completed * stageFraction +
          (renderFraction ?? (stageState.some((s) => s.status === "active") ? stageFraction / 2 : 0));

  const visible =
    projectStatus !== "done" ||
    stageState.some((s) => s.status === "active" || s.status === "queued");

  if (!visible && projectStatus === "done") {
    return (
      <div className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
        {stageState.length > 2
          ? "Downloaded, transcribed, analysed and rendered."
          : "Downloaded and transcribed."}
      </div>
    );
  }

  return (
    <Card className="mt-6">
      <CardContent className="pt-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Pipeline</h2>
          <span className="text-xs text-muted-foreground">
            {projectStatus === "done"
              ? "Completed"
              : projectStatus === "failed"
                ? "Failed"
                : `${Math.min(100, Math.round(progress))}%`}
          </span>
        </div>
        <Progress value={Math.min(100, progress)} className="mt-2" />

        <div
          className={cn(
            "mt-4 grid grid-cols-2 gap-3",
            stageState.length > 2 ? "sm:grid-cols-4" : "sm:grid-cols-2"
          )}
        >
          {stageState.map((stage) => (
            <div
              key={stage.key}
              className={cn(
                "rounded-lg border p-3 transition-colors",
                stage.status === "active" && "border-primary-500/60 bg-primary-500/5",
                stage.status === "completed" && "border-emerald-500/40",
                stage.status === "failed" && "border-destructive/50"
              )}
            >
              <div className="flex items-center gap-2">
                {stage.status === "completed" ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : stage.status === "active" ? (
                  <Loader2 className="h-4 w-4 animate-spin text-primary-500" />
                ) : stage.status === "failed" ? (
                  <XCircle className="h-4 w-4 text-destructive" />
                ) : (
                  <span className="h-4 w-4 rounded-full border-2 border-muted-foreground/30" />
                )}
                <span className="text-xs font-medium leading-tight">
                  {stage.label}
                </span>
              </div>
              {stage.waitingUntil && (
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Free transcription is used up for now. This continues by itself at{" "}
                  {stage.waitingUntil.toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}.
                </p>
              )}
              {stage.error && (
                <p className="mt-2 line-clamp-2 text-[11px] text-destructive">
                  {stage.error}
                </p>
              )}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
