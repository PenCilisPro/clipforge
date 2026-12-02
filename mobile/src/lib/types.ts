// Subset of frontend/lib/types.ts that the app reads.
export type ProjectStatus = "pending" | "processing" | "done" | "failed";
export type ClipStatus = "queued" | "rendering" | "ready" | "failed";
export type JobType = "download" | "transcribe" | "analyze" | "render" | "publish";
export type JobStatus = "queued" | "active" | "completed" | "failed";

export interface Clip {
  id: string;
  project_id: string;
  title: string | null;
  hook_text: string | null;
  start_time: number;
  end_time: number;
  virality_score: number | null;
  reason: string | null;
  hashtags: string[] | null;
  storage_path: string | null;
  status: ClipStatus;
  error_message: string | null;
  created_at: string;
}

export interface Job {
  id: string;
  job_type: JobType;
  status: JobStatus;
  error_message: string | null;
  created_at: string;
}

export interface Project {
  id: string;
  title: string | null;
  source_url: string | null;
  source_type: "url" | "upload";
  duration_seconds: number | null;
  status: ProjectStatus;
  error_message: string | null;
  created_at: string;
  project_mode?: "clips" | "transcript";
  cover?: { clip_id: string; thumbnail_url: string; score: number | null } | null;
  /** List endpoint: [{ count }]; detail endpoint: full rows. */
  clips?: Clip[] | { count: number }[];
  jobs?: Job[];
}

export interface Profile {
  id: string;
  email: string | null;
  display_name: string | null;
  plan: "free" | "pro" | "business";
  credits_remaining: number;
  is_admin?: boolean;
}

export interface Playback {
  video_url: string;
  thumbnail_url: string | null;
  is_final_render: boolean;
}
