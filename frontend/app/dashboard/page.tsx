"use client";

/**
 * Dashboard home — OpusClip-style launcher in ClipForge's brand orange:
 * promo banner, plan-upgrade bar, a central "get clips in 1 click" input
 * card, AI tools/recipe chips, demo projects and the user's projects below.
 */
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import {
  ArrowRight,
  Bot,
  Captions,
  Clapperboard,
  Crop,
  Crown,
  FileText,
  Gamepad2,
  Languages,
  Link2,
  Music4,
  Scan,
  Sparkles,
  Trophy,
  Upload,
  Wand2,
  X,
} from "lucide-react";

import { auth } from "@/lib/firebase";
import { apiFetch } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ProjectCard } from "@/components/dashboard/project-card";
import { OnboardingCard } from "@/components/dashboard/onboarding-card";
import { Reveal } from "@/components/dashboard/reveal";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type { Project } from "@/lib/types";

const PROMO_KEY = "cf-promo-dismissed";

/** Well-known Creative Commons sample videos (downloads cost no credits). */
const DEMO_PROJECTS = [
  {
    label: "Gaming stream highlights",
    icon: Gamepad2,
    url: "https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4",
    title: "Demo: Gaming stream",
  },
  {
    label: "Sports commentary",
    icon: Trophy,
    url: "https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4",
    title: "Demo: Sports commentary",
  },
  {
    label: "Music interview",
    icon: Music4,
    url: "https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4",
    title: "Demo: Music interview",
  },
];

type ToolChip = {
  label: string;
  icon: ComponentType<{ className?: string }>;
  /** Where a working tool navigates; null = "Soon". */
  href: string | null;
  description: string;
};

const TOOL_CHIPS: ToolChip[] = [
  { label: "Preset templates", icon: Wand2, href: "/dashboard/new", description: "Start from a caption template" },
  { label: "Captions", icon: Captions, href: "/dashboard/new", description: "Animated word-by-word captions" },
  { label: "Clip gaming streams", icon: Gamepad2, href: "/dashboard/new", description: "Tune the AI for gameplay footage" },
  { label: "Auto-edit talking videos", icon: Bot, href: "/dashboard/new", description: "Best for podcasts & interviews" },
  { label: "Reframe to 9:16", icon: Crop, href: "/dashboard/new", description: "Every render is vertical by default" },
  { label: "AI B-roll", icon: Clapperboard, href: null, description: "Planned in the clip editor" },
  { label: "Social edits", icon: Link2, href: "/dashboard/connections", description: "Connect YouTube, TikTok, Instagram…" },
  { label: "Google Drive import", icon: Upload, href: null, description: "Import straight from Drive" },
  { label: "Upscale resolution", icon: Scan, href: null, description: "Enhance to higher resolution" },
  { label: "Clean up recording", icon: Sparkles, href: null, description: "Remove noise & filler words" },
  { label: "Translate & dub", icon: Languages, href: null, description: "Dub clips into other languages" },
];

export default function DashboardHome() {
  const router = useRouter();
  const urlInputRef = useRef<HTMLInputElement>(null);
  const [firstName, setFirstName] = useState<string>("there");
  const [userId, setUserId] = useState<string | null>(null);
  const [plan, setPlan] = useState<string>("free");
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [projectFilter, setProjectFilter] = useState<"all" | "working" | "failed">("all");
  const [url, setUrl] = useState("");
  const [mode, setMode] = useState<"clips" | "transcript">("clips");
  const [promoHidden, setPromoHidden] = useState(true);
  const [showAllRecipes, setShowAllRecipes] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(true);

  // Per-user dismissal flags (keyed by uid so a shared browser stays tidy).
  useEffect(() => {
    setPromoHidden(localStorage.getItem(PROMO_KEY) === "1");
  }, []);

  // Profile bits for the greeting + upgrade bar + onboarding key.
  useEffect(() => {
    apiFetch<{ profile: { id?: string; display_name?: string | null; plan?: string } }>(
      "/api/me"
    )
      .then(({ profile }) => {
        const name = profile.display_name?.trim();
        if (name) setFirstName(name.split(" ")[0]);
        if (profile.plan) setPlan(profile.plan);
        if (profile.id) {
          setUserId(profile.id);
          setOnboardingDismissed(
            localStorage.getItem(`cf-onboarding-dismissed-${profile.id}`) === "1"
          );
        }
      })
      .catch(() => {});
  }, []);

  // Projects list — backend first, Firestore fallback (unchanged logic).
  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    async function loadViaBackend(): Promise<Project[]> {
      const { projects } = await apiFetch<{ projects: Project[] }>("/api/projects");
      return projects ?? [];
    }

    async function loadViaFirestore(): Promise<Project[]> {
      const result = await Promise.race([
        supabase
          .from("projects")
          .select("*, clips(count)")
          .order("created_at", { ascending: false }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
      ]);
      if (result) {
        const { data, error } = result;
        if (!error && data) return data as Project[];
      }
      throw new Error("Firestore project read failed");
    }

    async function load() {
      try {
        const loaded = await loadViaBackend();
        if (!cancelled) setProjects(loaded);
      } catch (backendErr) {
        console.warn("Backend project read failed, using Firestore:", backendErr);
        try {
          const loaded = await loadViaFirestore();
          if (!cancelled) setProjects(loaded);
        } catch (e) {
          console.error("Failed to load projects:", e);
          if (!cancelled) setProjects((prev) => (prev === null ? [] : prev));
        }
      }
    }

    const unsub = onAuthStateChanged(auth, (user) => {
      if (user) load();
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  const newestProjectId = useMemo(() => projects?.[0]?.id ?? null, [projects]);

  // Onboarding: shown to NEW accounts only (no projects at first load) until
  // dismissed — existing accounts are marked eligible=false and never see it.
  // Once the pipeline completes the card celebrates, then auto-dismisses.
  const [onboardingEligible, setOnboardingEligible] = useState<boolean | null>(null);
  const eligibilityCheckedRef = useRef(false);
  const pipelineDone = (projects ?? []).some((p) => p.status === "done");
  const onboardingSteps = useMemo(
    () => [
      {
        key: "link",
        label: "Paste a video link and create your first project",
        done: (projects?.length ?? 0) > 0,
      },
      {
        key: "pipeline",
        label: "Watch the pipeline transcribe, analyze and render",
        done: pipelineDone,
      },
      {
        key: "share",
        label: "Open your project to download or schedule the clips",
        // The CTA unlocks with the finished render — completing all three.
        done: pipelineDone,
      },
    ],
    [projects, pipelineDone]
  );
  const allStepsDone = onboardingSteps.every((s) => s.done);
  const showOnboarding = onboardingEligible === true && !onboardingDismissed;

  function dismissOnboarding() {
    setOnboardingDismissed(true);
    if (userId) localStorage.setItem(`cf-onboarding-dismissed-${userId}`, "1");
  }

  // Decide eligibility on the first real projects load: an account that
  // already has projects skips onboarding permanently.
  useEffect(() => {
    if (projects === null || eligibilityCheckedRef.current) return;
    eligibilityCheckedRef.current = true;
    const dismissed = userId
      ? localStorage.getItem(`cf-onboarding-dismissed-${userId}`) === "1"
      : false;
    if (projects.length > 0 || dismissed) {
      setOnboardingEligible(false);
      setOnboardingDismissed(true);
    } else {
      setOnboardingEligible(true);
    }
  }, [projects, userId]);

  // Celebrate + auto-dismiss shortly after the first render finishes.
  useEffect(() => {
    if (!allStepsDone || !showOnboarding) return;
    const t = setTimeout(dismissOnboarding, 9000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allStepsDone, showOnboarding]);

  function handleChip(chip: ToolChip) {
    if (chip.href) {
      router.push(chip.href);
      return;
    }
    if (chip.label === "AI B-roll" && newestProjectId) {
      router.push(`/dashboard/projects/${newestProjectId}`);
      toast.info("AI B-roll lives in the clip editor — open any ready clip.");
      return;
    }
    toast.info(`${chip.label} is coming soon — stay tuned!`);
  }

  function createFromUrl() {
    const link = url.trim();
    if (!link) return;
    // Hand off to the create-project page with everything prefilled — the
    // user reviews clip settings there before the pipeline starts.
    router.push(
      `/dashboard/new?tab=url&mode=${mode}&url=${encodeURIComponent(link)}`
    );
  }

  // Returning users get their projects right under the input card — the
  // marketing sections (recipes, demos) step aside once they've shipped.
  const veteran = (projects?.length ?? 0) > 0;

  // Status filter: at volume the question is "what still needs me?"
  const projectCounts = {
    all: projects?.length ?? 0,
    working: projects?.filter((p) => p.status === "processing" || p.status === "pending").length ?? 0,
    failed: projects?.filter((p) => p.status === "failed").length ?? 0,
  };
  const visibleProjects =
    projects?.filter((p) =>
      projectFilter === "all"
        ? true
        : projectFilter === "failed"
          ? p.status === "failed"
          : p.status === "processing" || p.status === "pending"
    ) ?? null;

  const projectsBlock = (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Projects</h2>
        {projects && projects.length > 0 && (
          <div role="group" aria-label="Filter projects" className="flex gap-1 text-sm">
            {(
              [
                ["all", "All"],
                ["working", "In progress"],
                ["failed", "Failed"],
              ] as const
            ).map(([key, label]) =>
              key !== "all" && projectCounts[key] === 0 ? null : (
                <button
                  key={key}
                  type="button"
                  aria-pressed={projectFilter === key}
                  onClick={() => setProjectFilter(key)}
                  className={cn(
                    "rounded-full px-3 py-1 transition-colors",
                    projectFilter === key
                      ? "bg-foreground/[0.08] text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {label} <span className="tabular-nums text-muted-foreground">{projectCounts[key]}</span>
                </button>
              )
            )}
          </div>
        )}
      </div>
      {projects === null ? (
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-36 rounded-xl" />
          ))}
        </div>
      ) : projects.length === 0 ? (
        // While onboarding is visible the checklist card covers the empty
        // state — avoid repeating it twice on one screen.
        showOnboarding ? null : (
          <div className="mt-4 rounded-xl border border-dashed p-10 text-center">
            <p className="font-medium">No projects yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Paste a link above and ClipForge will find the viral moments for you.
            </p>
          </div>
        )
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {(visibleProjects ?? []).map((project, i) => (
            <Reveal key={project.id} delay={Math.min(i, 6) * 0.05}>
              <ProjectCard
                project={project}
                onDeleted={(id) =>
                  setProjects((prev) => (prev ? prev.filter((p) => p.id !== id) : prev))
                }
              />
            </Reveal>
          ))}
        </div>
      )}
    </section>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      {/* Promo banner */}
      <AnimatePresence>
        {!promoHidden && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.3 }}
            className="relative overflow-hidden rounded-xl border bg-card py-3 pl-4 pr-10"
          >
            <Link
              href="/dashboard/assistant"
              className="group flex items-center gap-2 text-sm"
            >
              <Sparkles className="h-4 w-4 shrink-0 text-primary-500" />
              <span className="flex-1">
                <span className="font-medium">The new ClipForge is live:</span>{" "}
                <span className="text-muted-foreground">
                  multi-chat AI assistant, manual timeline editor & transcript exports.
                </span>{" "}
                <span className="inline-flex items-center gap-0.5 font-medium text-primary-600 dark:text-primary-400">
                  Try it <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </span>
            </Link>
            <button
              type="button"
              aria-label="Dismiss banner"
              className="absolute right-2 top-2 rounded p-1 text-muted-foreground hover:text-foreground"
              onClick={() => {
                setPromoHidden(true);
                localStorage.setItem(PROMO_KEY, "1");
              }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Plan upgrade bar (free plan only) */}
      {plan === "free" && (
        <Reveal>
          <div className="flex flex-wrap items-center justify-center gap-3 rounded-xl border bg-muted/50 px-4 py-2.5 text-sm">
            <Crown className="h-4 w-4 text-primary-500" />
            <span className="text-muted-foreground">
              Unlock watermark-free exports and more clips per video.
            </span>
            <Button asChild size="sm" variant="outline" className="border-primary-500/60 text-primary-600 hover:bg-primary-500/10 dark:text-primary-400">
              <Link href="/dashboard/upgrade">Upgrade plan</Link>
            </Button>
          </div>
        </Reveal>
      )}

      {/* Main input card */}
      <Reveal delay={0.05}>
        <div className="mx-auto w-full max-w-2xl">
          <div className="mb-3 flex items-end justify-between">
            <div className="flex gap-1 rounded-lg bg-muted p-1">
              <button
                type="button"
                onClick={() => setMode("clips")}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                  mode === "clips"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Clapperboard className="h-4 w-4" /> Clip long video
              </button>
              <button
                type="button"
                onClick={() => setMode("transcript")}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                  mode === "transcript"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <FileText className="h-4 w-4" /> Transcript only
              </button>
            </div>
            {newestProjectId ? (
              <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
                <Link href={`/dashboard/projects/${newestProjectId}`}>
                  <Wand2 /> Open editor
                </Link>
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                disabled
                title="Create a project first"
              >
                <Wand2 /> Open editor
              </Button>
            )}
          </div>

          <div>
            <form
              className="flex items-center gap-2 rounded-full border bg-card p-1.5 pl-4 shadow-[0_16px_48px_-20px_rgba(0,0,0,0.6)] transition-colors focus-within:border-foreground/25"
              onSubmit={(e) => {
                e.preventDefault();
                createFromUrl();
              }}
            >
              <Link2 aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
              <label htmlFor="home-url" className="sr-only">
                Video link
              </label>
              <input
                id="home-url"
                ref={urlInputRef}
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="Paste a YouTube, Twitch or podcast link"
                className="h-11 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
                required
              />
              <Button type="submit" size="lg" className="h-11 shrink-0 rounded-full px-5">
                {mode === "transcript" ? "Transcribe" : "Get clips"}
              </Button>
            </form>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
              <Link
                href="/dashboard/new?tab=upload"
                className="inline-flex items-center gap-1.5 transition-colors hover:text-primary-600 dark:hover:text-primary-400"
              >
                <Upload className="h-4 w-4" /> Upload a file
              </Link>
              <Link
                href={`/dashboard/new?url=${encodeURIComponent(DEMO_PROJECTS[0].url)}&title=${encodeURIComponent(DEMO_PROJECTS[0].title)}`}
                className="inline-flex items-center gap-1.5 transition-colors hover:text-primary-600 dark:hover:text-primary-400"
              >
                <Sparkles className="h-4 w-4" /> Try a sample project
              </Link>
              <span className="inline-flex items-center gap-1.5 cursor-default">
                <Upload className="h-4 w-4" /> Google Drive
                <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                  Soon
                </span>
              </span>
            </div>
          </div>
        </div>
      </Reveal>

      {/* First-run onboarding — hidden once any project renders or it's dismissed */}
      <OnboardingCard
        active={showOnboarding}
        steps={onboardingSteps}
        onDismiss={dismissOnboarding}
        onOpenProject={dismissOnboarding}
        newestProjectId={newestProjectId}
        onPasteLink={() => {
          urlInputRef.current?.focus();
          urlInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        }}
      />

      {/* Veterans get their work right under the input card */}
      {veteran && projectsBlock}

      {/* AI tools & quick recipes */}
      <Reveal delay={0.1}>
        <div className="text-center">
          <div className="mx-auto flex max-w-3xl flex-wrap justify-center gap-2">
            {(showAllRecipes ? TOOL_CHIPS : TOOL_CHIPS.slice(0, 7)).map((chip, i) => (
              <motion.button
                key={chip.label}
                type="button"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.03, duration: 0.25 }}
                onClick={() => handleChip(chip)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm transition-colors",
                  chip.href
                    ? "hover:border-primary-500/60 hover:text-primary-600 dark:hover:text-primary-400"
                    : "text-muted-foreground"
                )}
                title={chip.description}
              >
                <chip.icon className="h-3.5 w-3.5" />
                {chip.label}
                {!chip.href && (
                  <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                    Soon
                  </span>
                )}
              </motion.button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowAllRecipes((v) => !v)}
            className="mt-3 inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-primary-600 dark:hover:text-primary-400"
          >
            {showAllRecipes ? "Show fewer" : "See all Recipes"}
            <ArrowRight className={cn("h-3.5 w-3.5 transition-transform", showAllRecipes && "rotate-90")} />
          </button>
        </div>
      </Reveal>

      {/* Demo projects — onboarding material; veterans don't need it */}
      {!veteran && (
        <Reveal delay={0.15}>
          <section>
            <h2 className="text-sm font-semibold text-muted-foreground">Start from a demo project</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {DEMO_PROJECTS.map((demo) => (
                <Link
                  key={demo.title}
                  href={`/dashboard/new?url=${encodeURIComponent(demo.url)}&title=${encodeURIComponent(demo.title)}`}
                  className="group overflow-hidden rounded-xl border transition-colors hover:border-primary-500/60"
                >
                  <div className="flex h-28 flex-col justify-between bg-muted/60 p-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-background text-muted-foreground transition-colors group-hover:text-primary-500">
                      <demo.icon className="h-5 w-5" />
                    </span>
                    <p className="text-sm font-semibold">{demo.label}</p>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 text-xs text-muted-foreground">
                    Use as starting point
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:text-primary-500" />
                  </div>
                </Link>
              ))}
            </div>
          </section>
        </Reveal>
      )}

      {/* Newcomers find their projects at the bottom, below the tour */}
      {!veteran && projectsBlock}
    </div>
  );
}
