import { File, UploadType } from "expo-file-system";
import type { ImagePickerAsset } from "expo-image-picker";
import { api } from "./api";
import { auth } from "./firebase";
import { MAX_UPLOAD_BYTES } from "./config";

export type CreateOptions = {
  /** The user ticked "I own this video or have permission to use it". */
  rights_confirmed: true;
  title?: string;
  mode?: "clips" | "transcript";
  clip_length_pref?: "ai_optimized" | "10-14" | "15-30" | "31-45" | "60+";
  style_prefs?: string[];
};

function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-80) || "video.mp4";
}

/**
 * Upload a picked video straight to R2 and start a project.
 *
 * The website splits big files into 64 MB multipart chunks because browsers
 * can't stream a 1 GB file. Native can: the file is streamed from disk in a
 * single presigned PUT (R2 accepts up to 5 GB that way), so memory stays flat
 * and only two small calls hit the API.
 */
export async function uploadAndCreate(
  asset: ImagePickerAsset,
  options: CreateOptions,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal
): Promise<{ projectId: string }> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Not signed in");

  const file = new File(asset.uri);
  const size = asset.fileSize ?? file.size;
  if (size > MAX_UPLOAD_BYTES) {
    throw new Error(
      `This video is ${(size / 1024 ** 3).toFixed(2)} GB. The limit is 1 GB, so trim it or export it smaller.`
    );
  }

  const name = safeName(asset.fileName ?? file.name ?? "video.mp4");
  const path = `${uid}/${Date.now()}-${name}`;
  // The bucket only accepts video/mp4 here; the worker probes the real
  // container with ffmpeg, so .mov from the camera roll is fine.
  const { url } = await api<{ url: string }>("/api/uploads/presign", {
    method: "POST",
    body: { bucket: "source-videos", path, contentType: "video/mp4" },
  });

  const result = await file.upload(url, {
    httpMethod: "PUT",
    uploadType: UploadType.BINARY_CONTENT,
    headers: { "Content-Type": "video/mp4" },
    onProgress: ({ bytesSent, totalBytes }) =>
      onProgress(totalBytes ? bytesSent / totalBytes : 0),
    signal,
  });
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`Upload failed (${result.status}). Try again.`);
  }
  onProgress(1);

  return createProject({
    ...options,
    source_type: "upload",
    storage_path: path,
    title: options.title?.trim() || asset.fileName || "Untitled video",
  });
}

export function createFromUrl(sourceUrl: string, options: CreateOptions) {
  return createProject({
    ...options,
    source_type: "url",
    source_url: sourceUrl.trim(),
    title: options.title?.trim() || null,
  });
}

async function createProject(body: Record<string, unknown>) {
  const res = await api<{ project?: { id: string }; id?: string }>("/api/projects", {
    method: "POST",
    body,
  });
  const projectId = res.project?.id ?? res.id;
  if (!projectId) throw new Error("The server didn't return the new project");
  return { projectId };
}
