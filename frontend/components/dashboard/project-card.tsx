"use client";

import { useState } from "react";
import Link from "next/link";
import { Film, Loader2, Trash2, Upload, XCircle } from "lucide-react";
import { toast } from "sonner";

import { apiFetch } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { StatusBadge } from "@/components/dashboard/status-badge";
import {
  PlatformIcon,
  type Platform,
} from "@/components/landing/platform-icons";
import { formatDateTime, formatDuration } from "@/lib/utils";
import type { Project } from "@/lib/types";

/** Which platform a source link came from, for the card's icon. */
function sourcePlatform(url: string | null): Platform | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.replace(/^www\.|^m\./, "");
    if (/(^|\.)youtube\.com$|^youtu\.be$/.test(host))
      return url.includes("/shorts/") ? "shorts" : "youtube";
    if (/(^|\.)twitch\.tv$/.test(host)) return "twitch";
    if (/(^|\.)tiktok\.com$/.test(host)) return "tiktok";
    if (/(^|\.)instagram\.com$/.test(host)) return "instagram";
    if (/(^|\.)vimeo\.com$/.test(host)) return "vimeo";
    if (/(^|\.)zoom\.us$/.test(host)) return "zoom";
    if (/(^|\.)facebook\.com$|^fb\.watch$/.test(host)) return "facebook";
  } catch {
    // Not a URL: fall back to the generic icon.
  }
  return null;
}

export function ProjectCard({
  project,
  onDeleted,
}: {
  project: Project;
  onDeleted?: (id: string) => void;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);
  const platform =
    project.source_type === "url" ? sourcePlatform(project.source_url) : null;
  const clipCount = (project as Project & { clips?: { count: number }[] })
    .clips?.[0]?.count;

  async function handleDelete() {
    setDeleting(true);
    try {
      await apiFetch(`/api/projects/${project.id}`, { method: "DELETE" });
      toast.success("Project deleted");
      setConfirmOpen(false);
      onDeleted?.(project.id);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to delete project",
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <Link
        href={`/dashboard/projects/${project.id}`}
        className="group block h-full"
      >
        <Card className="flex h-full flex-col overflow-hidden transition-[transform,border-color,box-shadow] duration-300 ease-out group-hover:-translate-y-0.5 group-hover:border-primary-500/40 group-hover:shadow-[0_16px_40px_-16px_rgba(0,0,0,0.7)]">
          <div className="relative aspect-video overflow-hidden bg-[#141416]">
            {project.cover && !coverFailed ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- signed R2 URL */}
                <img
                  src={project.cover.thumbnail_url}
                  alt=""
                  loading="lazy"
                  onError={() => setCoverFailed(true)}
                  className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                />
                <span className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/25" />
              </>
            ) : (
              <CoverPlaceholder project={project} platform={platform} />
            )}

            <div className="absolute inset-x-2.5 top-2.5 flex items-start justify-between gap-2">
              {project.cover?.score != null && !coverFailed ? (
                <span
                  className="score-gradient rounded-md px-2 py-0.5 text-xs font-bold tabular-nums shadow-[0_2px_8px_rgba(0,0,0,0.35)]"
                  title="Virality score of the best clip"
                >
                  {project.cover.score}
                </span>
              ) : (
                <span />
              )}
              {/* "Done" is the normal state — only flag projects that need a look. */}
              {project.status !== "done" && (
                <span className="rounded-full bg-black/55 backdrop-blur-sm">
                  <StatusBadge status={project.status} />
                </span>
              )}
            </div>

            {project.duration_seconds != null && (
              <span className="absolute bottom-2.5 right-2.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white backdrop-blur-sm">
                {formatDuration(project.duration_seconds)}
              </span>
            )}
          </div>

          <CardContent className="flex flex-1 items-start gap-3 p-4">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground transition-colors group-hover:text-foreground">
              {platform ? (
                <PlatformIcon name={platform} className="h-4 w-4" />
              ) : project.source_type === "upload" ? (
                <Upload className="h-4 w-4" />
              ) : (
                <Film className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-sm font-semibold group-hover:text-primary-600 dark:group-hover:text-primary-400">
                {project.title ?? "Untitled project"}
              </h3>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {[
                  clipCount
                    ? `${clipCount} clip${clipCount === 1 ? "" : "s"}`
                    : null,
                  formatDateTime(project.created_at),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="-mr-1.5 h-8 w-8 shrink-0 text-muted-foreground opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 hover:text-destructive max-md:opacity-100"
              aria-label="Delete project"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setConfirmOpen(true);
              }}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </CardContent>
        </Card>
      </Link>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete this project?</DialogTitle>
            <DialogDescription>
              "{project.title ?? "Untitled project"}" and all of its clips will
              be permanently removed, including stored video files. This cannot
              be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setConfirmOpen(false)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete project"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Media area for projects without a clip thumbnail yet: says what is happening. */
function CoverPlaceholder({
  project,
  platform,
}: {
  project: Project;
  platform: Platform | null;
}) {
  if (project.status === "processing" || project.status === "pending") {
    return (
      <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(ellipse_at_50%_60%,hsl(var(--primary)/0.16),transparent_65%)]">
        <div className="flex flex-col items-center gap-2 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
          <span className="text-xs text-muted-foreground">
            {project.status === "pending"
              ? "Queued"
              : "Finding the best moments"}
          </span>
        </div>
      </div>
    );
  }
  if (project.status === "failed") {
    return (
      <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(ellipse_at_50%_60%,hsl(var(--destructive)/0.14),transparent_65%)]">
        <div className="flex flex-col items-center gap-2 px-6 text-center">
          <XCircle className="h-6 w-6 text-destructive" />
          <span className="line-clamp-2 text-xs text-muted-foreground">
            {project.error_message ??
              "Processing failed. Open the project for details."}
          </span>
        </div>
      </div>
    );
  }
  return (
    <div className="absolute inset-0 grid place-items-center bg-gradient-to-br from-[#1c1c1f] to-[#121214] text-muted-foreground/60">
      {platform ? (
        <PlatformIcon name={platform} className="h-9 w-9" />
      ) : (
        <Film className="h-9 w-9" />
      )}
    </div>
  );
}
