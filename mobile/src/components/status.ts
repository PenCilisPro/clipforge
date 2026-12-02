import type { Clip, Job, Project } from "@/lib/types";

const STAGE_LABEL: Record<string, string> = {
  download: "Downloading",
  transcribe: "Transcribing",
  analyze: "Finding moments",
  render: "Rendering clips",
  publish: "Publishing",
};

/** One human line for where a project is in the pipeline. */
export function projectStatus(p: Project): {
  label: string;
  tone: "brand" | "success" | "danger" | "muted";
  busy: boolean;
} {
  if (p.status === "failed") return { label: "Failed", tone: "danger", busy: false };
  if (p.status === "done") return { label: "Ready", tone: "success", busy: false };
  if (p.status === "pending") return { label: "Queued", tone: "muted", busy: true };
  const active = (p.jobs ?? []).find((j: Job) => j.status === "active");
  return {
    label: (active && STAGE_LABEL[active.job_type]) || "Processing",
    tone: "brand",
    busy: true,
  };
}

export function isProjectBusy(p: Project) {
  return p.status === "pending" || p.status === "processing";
}

export function isClipBusy(c: Clip) {
  return c.status === "queued" || c.status === "rendering";
}
