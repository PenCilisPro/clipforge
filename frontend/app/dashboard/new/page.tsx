"use client";

import { Suspense, useEffect, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, Clapperboard, CloudRain, FileText, Flame, Heart, Laugh, Lightbulb, Link2, Loader2, Megaphone, Music, Sparkles, Sun, Type, Upload } from "lucide-react";

import { apiFetch } from "@/lib/api";
import { cn, formatDuration, safeUploadName } from "@/lib/utils";
import { Reveal } from "@/components/dashboard/reveal";
import {
  CaptionStyleControls,
  DEFAULT_CAPTION_STYLE,
  type CaptionStyleValue,
} from "@/components/dashboard/caption-style-controls";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { createClient } from "@/lib/supabase/client";
import { MAX_UPLOAD_BYTES, uploadVideoToR2 } from "@/lib/storage";

const CLIP_COUNT_TIERS = [
  { value: "1-5", label: "1–5 clips" },
  { value: "6-10", label: "6–10 clips", tier: "pro" },
  { value: "11-15", label: "11–15 clips", tier: "pro" },
] as const;

const CLIP_LENGTHS = [
  { value: "10-14", label: "10–14 seconds" },
  { value: "15-30", label: "15–30 seconds" },
  { value: "31-45", label: "31–45 seconds" },
  { value: "60+", label: "Above 1 minute" },
  { value: "ai_optimized", label: "AI optimized" },
];

const MOODS = [
  "upbeat",
  "chill",
  "dramatic",
  "corporate",
  "energetic",
  "happy",
  "epic",
  "background",
];

// Moment styles the AI scouts for — kept in sync with the backend's
// MOMENT_STYLES whitelist (backend/src/routes/projects.js). Max 4 per project.
const MOMENT_STYLES = [
  { key: "funny", label: "Funny", hint: "Punchlines, banter, laughing fits", icon: Laugh },
  { key: "wholesome", label: "Wholesome", hint: "Warm, heartfelt, feel-good moments", icon: Heart },
  { key: "sad", label: "Sad & emotional", hint: "Vulnerable, tearjerker, heavy moments", icon: CloudRain },
  { key: "hype", label: "Hype", hint: "High-energy, shocking, adrenaline moments", icon: Flame },
  { key: "inspiring", label: "Inspiring", hint: "Motivating, uplifting, comebacks", icon: Sun },
  { key: "dramatic", label: "Dramatic", hint: "Tense, confrontational, story arcs", icon: Sparkles },
  { key: "informative", label: "Informative", hint: "Insights, how-tos, useful takeaways", icon: Lightbulb },
  { key: "controversial", label: "Controversial", hint: "Hot takes that spark the comments", icon: Megaphone },
];

// Content niches — kept in sync with NICHES in worker/src/lib/viralPatterns.js
// and the backend whitelist (backend/src/routes/projects.js). "auto" lets the
// worker detect the niche from the transcript.
const NICHES = [
  { value: "auto", label: "Detect automatically" },
  { value: "podcast", label: "Podcast / interview" },
  { value: "business", label: "Business / entrepreneurship" },
  { value: "finance", label: "Personal finance / investing" },
  { value: "fitness", label: "Fitness / health" },
  { value: "self_improvement", label: "Self-improvement / mindset" },
  { value: "relationships", label: "Relationships / dating" },
  { value: "comedy", label: "Comedy / entertainment" },
  { value: "true_crime", label: "True crime / storytime" },
  { value: "tech", label: "Tech / AI" },
  { value: "education", label: "Education / science / history" },
  { value: "gaming", label: "Gaming / streaming" },
  { value: "faith", label: "Faith / sermon" },
  { value: "food", label: "Food / cooking" },
];

// Spoken languages — kept in sync with LANGUAGES in backend/src/routes/projects.js.
const LANGUAGES = [
  { value: "auto", label: "Detect automatically" },
  { value: "th", label: "Thai" },
  { value: "en", label: "English" },
  { value: "es", label: "Spanish" },
  { value: "pt", label: "Portuguese" },
  { value: "fr", label: "French" },
  { value: "de", label: "German" },
  { value: "it", label: "Italian" },
  { value: "ru", label: "Russian" },
  { value: "hi", label: "Hindi" },
  { value: "id", label: "Indonesian" },
  { value: "vi", label: "Vietnamese" },
  { value: "zh", label: "Chinese" },
  { value: "ja", label: "Japanese" },
  { value: "ko", label: "Korean" },
];

interface MusicTrack {
  id: string;
  name: string;
  artist: string;
  duration: number;
  audio: string;
  image: string | null;
}

/**
 * Wraps the form in Suspense — useSearchParams() requires it during
 * static prerendering in the App Router.
 */
export default function NewProjectPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-2xl py-16" />}>
      <NewProjectForm />
    </Suspense>
  );
}

function NewProjectForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [tab, setTab] = useState<"url" | "upload">("url");
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  // Rights confirmation: required before any project is created.
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);

  // What the pipeline should produce: AI clips (default) or just a transcript.
  const [mode, setMode] = useState<"clips" | "transcript">("clips");

  // Render preferences
  const [clipCountTier, setClipCountTier] = useState("1-5");
  const [clipLength, setClipLength] = useState("ai_optimized");
  // Style of the project — the moment vibes the AI should scout for.
  const [stylePrefs, setStylePrefs] = useState<string[]>([]);
  const [niche, setNiche] = useState("auto");
  const [language, setLanguage] = useState("auto");
  const [brollEnabled, setBrollEnabled] = useState(true);
  const [plan, setPlan] = useState<string>("free");
  const [isAdmin, setIsAdmin] = useState(false);
  // Caption defaults — applied to every clip this project creates.
  const [captionStyle, setCaptionStyle] = useState<CaptionStyleValue>(DEFAULT_CAPTION_STYLE);

  // A link pasted into the landing page hero survives sign-in via sessionStorage.
  useEffect(() => {
    try {
      const pending = sessionStorage.getItem("cf_pending_url");
      if (pending) {
        setUrl(pending);
        sessionStorage.removeItem("cf_pending_url");
      }
    } catch {
      // storage unavailable
    }
  }, []);

  // Deep-link prefill from the dashboard home (?tab=upload&url=…&title=…&mode=…).
  useEffect(() => {
    const tabParam = searchParams.get("tab");
    if (tabParam === "upload" || tabParam === "url") setTab(tabParam);
    const urlParam = searchParams.get("url");
    if (urlParam) setUrl(urlParam);
    const titleParam = searchParams.get("title");
    if (titleParam) setTitle(titleParam);
    const modeParam = searchParams.get("mode");
    if (modeParam === "transcript" || modeParam === "clips") setMode(modeParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    (async () => {
      try {
        const { profile } = await apiFetch<{
          profile: { plan?: string; is_admin?: boolean };
        }>("/api/me");
        setPlan(profile.plan ?? "free");
        setIsAdmin(Boolean(profile.is_admin));
      } catch {
        // Non-fatal: the backend re-checks entitlements on create anyway.
      }
    })();
  }, []);

  const paidFeatures = plan === "pro" || plan === "business" || isAdmin;
  const [mood, setMood] = useState("upbeat");
  const [tracks, setTracks] = useState<MusicTrack[] | null>(null);
  const [tracksLoading, setTracksLoading] = useState(false);
  const [selectedTrack, setSelectedTrack] = useState<MusicTrack | null>(null);

  async function loadTracks(chosenMood: string, quiet = false) {
    setTracksLoading(true);
    setSelectedTrack(null);
    try {
      const data = await apiFetch<{ configured: boolean; tracks: MusicTrack[] }>(
        `/api/music?mood=${encodeURIComponent(chosenMood)}`
      );
      setTracks(data.tracks);
      if (!data.configured && !quiet) {
        toast.info("Music catalog isn't configured yet — create the project without music.");
      }
    } catch {
      setTracks([]);
      if (!quiet) toast.error("Couldn't load music — you can still create the project.");
    } finally {
      setTracksLoading(false);
    }
  }

  // The mood select starts on "upbeat"; load its tracks up front, since
  // picking the already-selected mood never fires onValueChange.
  useEffect(() => {
    if (mode === "clips" && tracks == null && !tracksLoading) void loadTracks(mood, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  async function getUserId(): Promise<string> {
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) throw new Error("Not signed in");
    return session.user.id;
  }

  function musicFields() {
    return selectedTrack
      ? {
          music_url: selectedTrack.audio,
          music_title: selectedTrack.name,
          music_artist: selectedTrack.artist,
          music_mood: mood,
        }
      : {};
  }

  function toggleStyle(key: string) {
    setStylePrefs((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length >= 4) {
        toast.info("Up to 4 styles per project");
        return prev;
      }
      return [...prev, key];
    });
  }

  async function createProject(body: Record<string, unknown>) {
    await apiFetch("/api/projects", {
      method: "POST",
      body: {
        mode,
        clip_count_tier: clipCountTier,
        clip_length_pref: clipLength,
        style_prefs: stylePrefs,
        niche,
        language,
        broll_enabled: brollEnabled,
        ...captionStyle,
        ...musicFields(),
        rights_confirmed: rightsConfirmed,
        ...body,
      },
    });
  }

  async function handleUrlSubmit() {
    if (!/^https?:\/\/\S+\.\S+/.test(url.trim())) {
      toast.error("Paste a full video link, starting with https://");
      return;
    }
    if (!rightsConfirmed) {
      toast.error("Confirm you have the rights to use this video first");
      return;
    }
    setBusy(true);
    try {
      await createProject({
        source_type: "url",
        source_url: url.trim(),
        title: title || null,
      });
      toast.success("Project created", {
        description:
          mode === "transcript"
            ? "Transcription is running — your downloadable transcript will appear on the project page."
            : "The pipeline is running — follow progress on the project page.",
      });
      router.push("/dashboard");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create project");
    } finally {
      setBusy(false);
    }
  }

  function handleCreate() {
    if (busy) return;
    if (tab === "upload") void handleUploadSubmit();
    else void handleUrlSubmit();
  }

  function pickFile(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    if (selected) setFile(selected);
  }

  async function handleUploadSubmit() {
    if (!file) {
      toast.error("Choose a video file to upload first");
      return;
    }
    if (!rightsConfirmed) {
      toast.error("Confirm you have the rights to use this video first");
      return;
    }
    setBusy(true);
    setUploadPct(0);
    try {
      const userId = await getUserId();

      if (file.size > MAX_UPLOAD_BYTES) {
        throw new Error(
          `This file is ${(file.size / 1024 / 1024 / 1024).toFixed(2)} GB — the upload limit is 1 GB. ` +
            "Trim it or export at a lower bitrate and try again."
        );
      }

      // Small files go up in one piece; large ones are assembled inside R2
      // part by part (64 MB), so no source-sized bytes pass through the API.
      const storagePath = await uploadVideoToR2(
        userId,
        `${userId}/${Date.now()}-${safeUploadName(file.name)}`,
        file,
        (uploaded, total) => setUploadPct(Math.min(99, Math.round((uploaded / total) * 100)))
      );
      setUploadPct(100);

      await createProject({
        source_type: "upload",
        storage_path: storagePath,
        title: title || file.name,
      });

      toast.success("Upload complete", {
        description:
          mode === "transcript"
            ? "Transcription is starting — your downloadable transcript will appear on the project page."
            : "Transcription and AI analysis are starting now.",
      });
      router.push("/dashboard");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed");
    } finally {
      setBusy(false);
      setUploadPct(null);
    }
  }

  return (
    <Reveal className="mx-auto max-w-2xl">
      <Button variant="ghost" size="sm" asChild className="mb-4 -ml-2">
        <Link href="/dashboard">
          <ArrowLeft /> Back to projects
        </Link>
      </Button>

      <h1 className="text-2xl font-bold tracking-tight">New Project</h1>
      <p className="text-sm text-muted-foreground">
        ClipForge will transcribe the video, find viral moments and render
        vertical captioned clips.
      </p>

      <Tabs value={tab} onValueChange={(v) => setTab(v === "upload" ? "upload" : "url")} className="mt-6">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="url">
            <Link2 className="mr-2 h-4 w-4" /> Paste a link
          </TabsTrigger>
          <TabsTrigger value="upload">
            <Upload className="mr-2 h-4 w-4" /> Upload a file
          </TabsTrigger>
        </TabsList>

        <TabsContent value="url">
          <Card>
            <CardHeader>
              <CardTitle>Video URL</CardTitle>
              <CardDescription>
                YouTube, Vimeo, Zoom recordings and most podcast hosts are
                supported.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => { e.preventDefault(); handleCreate(); }} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="url">Link</Label>
                  <Input
                    id="url"
                    type="url"
                    placeholder="https://www.youtube.com/watch?v=..."
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="title">Project name (optional)</Label>
                  <Input
                    id="title"
                    placeholder="Ep. 42 — Scaling a SaaS to $1M"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </div>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="upload">
          <Card>
            <CardHeader>
              <CardTitle>Upload video</CardTitle>
              <CardDescription>
                MP4, MOV, WEBM or MKV — uploaded straight to Cloudflare R2,
                up to 1 GB.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div
                className={cn(
                  "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-10 text-center transition-colors",
                  dragOver
                    ? "border-primary-500 bg-primary-500/5"
                    : "border-border hover:border-primary-500/50"
                )}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) setFile(dropped);
                }}
              >
                <Upload className="h-8 w-8 text-primary-500" />
                {file ? (
                  <>
                    <p className="mt-3 text-sm font-medium">{file.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {(file.size / 1024 / 1024).toFixed(1)} MB — click to
                      change
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-3 text-sm font-medium">
                      Click to select or drag &amp; drop
                    </p>
                    <p className="text-xs text-muted-foreground">
                      MP4, MOV, WEBM, MKV up to 4K
                    </p>
                  </>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/mp4,video/quicktime,video/webm,video/x-matroska,video/*"
                  className="hidden"
                  onChange={pickFile}
                />
              </div>

              {uploadPct != null && uploadPct < 100 && (
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full score-gradient transition-all"
                    style={{ width: `${uploadPct}%` }}
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="upload-title">Project name (optional)</Label>
                <Input
                  id="upload-title"
                  placeholder="My webinar recording"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Project type — clips pipeline or transcript only */}
      <div className="mt-6">
        <div className="grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setMode("clips")}
            className={cn(
              "rounded-xl border p-4 text-left transition-colors",
              mode === "clips"
                ? "border-primary-500 ring-2 ring-primary-500/30"
                : "hover:border-primary-500/50"
            )}
          >
            <span className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="h-4 w-4 text-primary-500" /> Auto clips
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              Transcribe, find viral moments and render captioned vertical clips.
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMode("transcript")}
            className={cn(
              "rounded-xl border p-4 text-left transition-colors",
              mode === "transcript"
                ? "border-primary-500 ring-2 ring-primary-500/30"
                : "hover:border-primary-500/50"
            )}
          >
            <span className="flex items-center gap-2 text-sm font-semibold">
              <FileText className="h-4 w-4 text-primary-500" /> Transcript only
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              Just transcribe the video — download the transcript as Markdown,
              PDF or Word. No clips.
            </span>
          </button>
        </div>
      </div>

      {/* Preferences — shared by both creation paths */}
      <div className="mt-6 space-y-6">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Spoken language</CardTitle>
            <CardDescription>
              Captions, titles and hooks come out in this language. Picking it
              yourself is safer than automatic for Thai, or when people mix
              languages.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Select value={language} onValueChange={setLanguage}>
              <SelectTrigger className="w-full sm:w-64" aria-label="Spoken language">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LANGUAGES.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </CardContent>
        </Card>

        {mode === "clips" && (
          <>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Number of clips</CardTitle>
            <CardDescription>
              How many clips should the AI pick from this video? Tiers above
              5 clips need a Pro subscription.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Select
              value={clipCountTier}
              onValueChange={setClipCountTier}
            >
              <SelectTrigger className="w-full sm:w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CLIP_COUNT_TIERS.map((option) => {
                  const locked = "tier" in option && !paidFeatures;
                  return (
                    <SelectItem
                      key={option.value}
                      value={option.value}
                      disabled={locked}
                    >
                      {option.label}
                      {locked ? " — Pro" : ""}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
            {!paidFeatures && (
              <p className="mt-2 text-xs text-muted-foreground">
                Upgrade to Pro to generate up to 15 clips per video.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Clip length</CardTitle>
            <CardDescription>
              How long should the generated clips be? "AI optimized" lets the AI
              pick the most engaging length per moment. Clips always end on a
              finished sentence — if a sentence needs a little more room, the AI
              trims from the front instead of cutting it short.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Select value={clipLength} onValueChange={setClipLength}>
              <SelectTrigger className="w-full sm:w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CLIP_LENGTHS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Niche</CardTitle>
            <CardDescription>
              Each niche has its own short-form formats (money math for
              finance, myth busts for fitness, red flags for dating). The AI
              looks for moments that fit them. Leave it on automatic unless it
              guesses wrong.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Select value={niche} onValueChange={setNiche}>
              <SelectTrigger className="w-full sm:w-64" aria-label="Niche">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {NICHES.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Style of the project</CardTitle>
            <CardDescription>
              Pick the kind of moments the AI should scout for — it will hunt
              the video for those vibes and can stitch several moments into one
              clip. Optional, up to 4 styles.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {MOMENT_STYLES.map(({ key, label, hint, icon: Icon }) => {
                const selected = stylePrefs.includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleStyle(key)}
                    title={hint}
                    aria-pressed={selected}
                    className={cn(
                      "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                      selected
                        ? "border-primary-500 bg-primary-500/10 text-primary-300"
                        : "border-border text-muted-foreground hover:border-primary-500/40 hover:text-foreground"
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-3.5 w-3.5",
                        selected ? "text-primary-400" : "text-muted-foreground"
                      )}
                    />
                    {label}
                  </button>
                );
              })}
            </div>
            {stylePrefs.length > 0 && (
              <p className="mt-2.5 text-xs text-muted-foreground">
                Scouting for:{" "}
                {stylePrefs
                  .map((k) => MOMENT_STYLES.find((s) => s.key === k)?.label ?? k)
                  .join(", ")}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Clapperboard className="h-4 w-4 text-primary-500" /> AI B-roll
            </CardTitle>
            <CardDescription>
              Let the AI cut away to stock footage during descriptive moments —
              it keeps the hook on-camera and never covers more than 40% of a
              clip. You can fine-tune the cutaways per clip later.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="broll-toggle" className="text-sm font-normal">
                Add AI-picked B-roll to every clip
              </Label>
              <Switch
                id="broll-toggle"
                checked={brollEnabled}
                onCheckedChange={setBrollEnabled}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Type className="h-4 w-4 text-primary-500" /> Caption style
            </CardTitle>
            <CardDescription>
              Template, font, colors and effects for your captions — applied to
              every clip in this project. You can still tweak each clip later.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CaptionStyleControls
              value={captionStyle}
              onChange={(patch) => setCaptionStyle((prev) => ({ ...prev, ...patch }))}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Music className="h-4 w-4 text-primary-500" /> Background music
              (optional)
            </CardTitle>
            <CardDescription>
              Pick a mood to browse the free-to-use Jamendo catalog. The track
              plays quietly under the voiceover in every clip.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-2">
              <Select
                value={mood}
                onValueChange={(v) => {
                  setMood(v);
                  loadTracks(v);
                }}
              >
                <SelectTrigger className="w-full sm:w-56">
                  <SelectValue placeholder="Choose a mood" />
                </SelectTrigger>
                <SelectContent>
                  {MOODS.map((m) => (
                    <SelectItem key={m} value={m} className="capitalize">
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedTrack && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedTrack(null)}
                >
                  Clear
                </Button>
              )}
            </div>

            {tracksLoading && (
              <div className="space-y-2">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            )}

            {!tracksLoading && tracks != null && tracks.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No tracks found for this mood — try another one.
              </p>
            )}

            {!tracksLoading &&
              tracks?.map((track) => {
                const selected = selectedTrack?.id === track.id;
                return (
                  <div
                    key={track.id}
                    className={cn(
                      "space-y-2 rounded-lg border p-3 transition-colors",
                      selected
                        ? "border-primary-500 bg-primary-500/5"
                        : "hover:border-primary-500/40"
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{track.name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {track.artist} · {formatDuration(track.duration)}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant={selected ? "default" : "outline"}
                        onClick={() =>
                          setSelectedTrack(selected ? null : track)
                        }
                      >
                        {selected ? "Selected" : "Use track"}
                      </Button>
                    </div>
                    {/* Jamendo preview player */}
                    <audio
                      controls
                      preload="none"
                      src={track.audio}
                      className="h-8 w-full"
                    />
                  </div>
                );
              })}

            {tracks != null && tracks.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Music by Jamendo artists (Creative Commons licenses).
              </p>
            )}
          </CardContent>
        </Card>
          </>
        )}
      </div>

      {/* One create action for both sources, after every setting. */}
      <div className="sticky bottom-0 z-10 -mx-4 mt-8 border-t bg-background px-4 pb-4 pt-4 md:-mx-6 md:px-6">
        <RightsCheckbox id="rights" checked={rightsConfirmed} onChange={setRightsConfirmed} />
        <Button
          className="mt-3 w-full"
          size="lg"
          disabled={busy || !rightsConfirmed || (tab === "upload" ? !file : !url.trim())}
          onClick={handleCreate}
        >
          {busy && <Loader2 className="animate-spin" />}
          {busy && uploadPct != null
            ? `Uploading… ${uploadPct}%`
            : tab === "upload"
              ? mode === "transcript" ? "Upload & transcribe" : "Upload & create clips"
              : mode === "transcript" ? "Create transcript" : "Create clips"}
        </Button>
      </div>
    </Reveal>
  );
}

/** "I have the rights" confirmation shown above the create button. */
function RightsCheckbox({
  id,
  checked,
  onChange,
}: {
  id: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="flex items-start gap-2.5 text-sm text-muted-foreground">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-[hsl(var(--primary))]"
      />
      <span>
        I own this video or have the creator&apos;s permission to clip and publish it, as
        set out in the{" "}
        <Link href="/terms" target="_blank" className="font-medium text-foreground underline underline-offset-4">
          Terms
        </Link>{" "}
        and{" "}
        <Link href="/copyright" target="_blank" className="font-medium text-foreground underline underline-offset-4">
          Copyright Policy
        </Link>
        .
      </span>
    </label>
  );
}
