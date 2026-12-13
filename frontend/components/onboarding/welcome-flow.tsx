"use client";

/**
 * Post-signup questions, one per screen. Every step can be skipped and the
 * whole flow takes under a minute. Answers are stored on the profile
 * (`onboarding`) for later personalization; nothing reads them yet.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, Loader2 } from "lucide-react";

import { Logo } from "@/components/logo";
import { PlatformIcon, type Platform } from "@/components/landing/platform-icons";
import { cn } from "@/lib/utils";
import {
  GOALS,
  PLATFORMS,
  ROLES,
  SOURCES,
  type Choice,
  type OnboardingAnswers,
  type OnboardingStatus,
} from "@/lib/onboarding";
import { apiFetch } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";

const EASE = [0.22, 1, 0.36, 1] as const;
const STEPS = ["name", "role", "platforms", "goal", "source"] as const;
type Step = (typeof STEPS)[number] | "done";

/** Local fallback so a failed save never traps the user in a redirect loop. */
export const doneKey = (uid: string) => `cf-onboarding-done:v1:${uid}`;

function markDoneLocally(uid: string, status: OnboardingStatus) {
  try {
    localStorage.setItem(doneKey(uid), status);
  } catch {
    // storage unavailable: the profile flag is the source of truth anyway
  }
}

/** Name the actual problem: offline, signed out, or blocked by the server. */
function saveErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return "You're offline. Reconnect, then press Finish again.";
  }
  if (/permission|insufficient/i.test(msg)) {
    return "We couldn't save your answers: the server refused the write. Press Finish to retry, or continue without saving.";
  }
  if (/not signed in|unauthenticated|401/i.test(msg)) {
    return "Your session expired before we could save. Log in again, or continue without saving.";
  }
  return "We couldn't save your answers. Press Finish to retry, or continue without saving.";
}

const pill =
  "inline-flex h-11 items-center justify-center gap-2 rounded-full px-6 text-sm font-medium transition-[background-color,border-color,transform,box-shadow,opacity] duration-200 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background disabled:pointer-events-none disabled:opacity-40";

export function WelcomeFlow({
  uid,
  initialName,
}: {
  uid: string;
  initialName: string;
}) {
  const router = useRouter();
  const reduce = useReducedMotion() ?? false;
  const [stepIndex, setStepIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<OnboardingAnswers>({
    displayName: initialName,
    role: null,
    platforms: [],
    goal: null,
    source: null,
  });
  const advanceTimer = useRef<ReturnType<typeof setTimeout>>();

  const step: Step = stepIndex < STEPS.length ? STEPS[stepIndex] : "done";
  const firstName = answers.displayName.trim().split(/\s+/)[0] || "there";

  const persist = useCallback(
    async (status: OnboardingStatus) => {
      const name = answers.displayName.trim();
      // Backend first: it writes with the admin SDK, so it doesn't depend on
      // the deployed Firestore rules. The direct write is the fallback for a
      // backend that's down or not yet deployed with this route.
      try {
        await apiFetch("/api/me/onboarding", {
          method: "POST",
          body: {
            status,
            display_name: name || null,
            role: answers.role,
            platforms: answers.platforms,
            goal: answers.goal,
            source: answers.source,
          },
        });
      } catch (apiErr) {
        const supabase = createClient();
        const { error } = await supabase
          .from("profiles")
          .update({
            ...(name ? { display_name: name } : {}),
            onboarding_status: status,
            onboarding: {
              role: answers.role,
              platforms: answers.platforms,
              goal: answers.goal,
              source: answers.source,
              finished_at: new Date().toISOString(),
              version: 1,
            },
          })
          .eq("id", uid);
        if (error) {
          console.error("[welcome] save failed", { api: apiErr, firestore: error });
          throw new Error(error.message);
        }
      }
      markDoneLocally(uid, status);
    },
    [answers, uid]
  );

  const go = useCallback((delta: 1 | -1) => {
    clearTimeout(advanceTimer.current);
    setDirection(delta);
    setStepIndex((i) => Math.max(0, Math.min(STEPS.length, i + delta)));
  }, []);

  async function next() {
    if (step === "source") {
      setSaving(true);
      setSaveError(null);
      try {
        await persist("complete");
        go(1);
      } catch (err) {
        setSaveError(saveErrorMessage(err));
      } finally {
        setSaving(false);
      }
      return;
    }
    go(1);
  }

  /** Saving failed twice: let them in anyway; this browser won't ask again. */
  function continueAnyway() {
    markDoneLocally(uid, "complete");
    setSaveError(null);
    go(1);
  }

  async function skipAll() {
    setSaving(true);
    try {
      await persist("skipped");
    } catch {
      markDoneLocally(uid, "skipped");
    }
    router.push("/dashboard");
  }

  /** Single-choice steps move on by themselves after a beat. */
  function pickAndAdvance(key: "role" | "goal" | "source", value: string) {
    setAnswers((a) => ({ ...a, [key]: value }));
    if (key === "source") return; // last question: let them press Finish
    clearTimeout(advanceTimer.current);
    advanceTimer.current = setTimeout(() => go(1), reduce ? 0 : 360);
  }

  useEffect(() => () => clearTimeout(advanceTimer.current), []);

  const canContinue =
    step === "name" ? answers.displayName.trim().length > 0 : true;
  const answered =
    (step === "role" && !!answers.role) ||
    (step === "platforms" && answers.platforms.length > 0) ||
    (step === "goal" && !!answers.goal) ||
    (step === "source" && !!answers.source);

  // Enter continues from anywhere in a step, as in a form.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Enter" || step === "done" || saving || !canContinue) return;
      const t = e.target as HTMLElement;
      if (t.tagName === "BUTTON" || t.tagName === "A") return;
      e.preventDefault();
      void next();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const variants = {
    enter: (d: number) =>
      reduce ? { opacity: 0 } : { opacity: 0, x: d * 28, filter: "blur(6px)" },
    center: { opacity: 1, x: 0, filter: "blur(0px)" },
    exit: (d: number) =>
      reduce ? { opacity: 0 } : { opacity: 0, x: d * -28, filter: "blur(6px)" },
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex h-20 items-center justify-between px-6 sm:px-10">
        <Logo href="/dashboard" />
        {step !== "done" && (
          <button
            type="button"
            onClick={skipAll}
            disabled={saving}
            className="rounded-full px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            Skip for now
          </button>
        )}
      </header>

      <div className="mx-auto w-full max-w-[600px] px-6">
        <Progress index={stepIndex} total={STEPS.length} />
      </div>

      <main className="mx-auto w-full max-w-[600px] px-6 pb-16 pt-12 sm:pt-[9vh]">
        <div className="relative min-h-[300px] sm:min-h-[440px]">
          <AnimatePresence mode="wait" custom={direction} initial={false}>
            <motion.section
              key={step}
              custom={direction}
              variants={variants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.42, ease: EASE }}
              aria-labelledby={`q-${step}`}
            >
              {step === "name" && (
                <Question
                  id="q-name"
                  title="What should we call you?"
                  help="This is the name on your dashboard. You can change it in Settings."
                >
                  <input
                    autoFocus
                    aria-labelledby="q-name"
                    value={answers.displayName}
                    onChange={(e) =>
                      setAnswers((a) => ({ ...a, displayName: e.target.value }))
                    }
                    maxLength={60}
                    placeholder="Your name"
                    autoComplete="name"
                    className="h-14 w-full rounded-2xl border border-input bg-card px-5 text-lg shadow-[0_1px_2px_rgba(0,0,0,0.04)] outline-none transition-[border-color,box-shadow] duration-200 placeholder:text-muted-foreground/60 hover:border-foreground/25 focus:border-foreground/60 focus:ring-4 focus:ring-foreground/[0.06]"
                  />
                </Question>
              )}

              {step === "role" && (
                <Question
                  id="q-role"
                  title={`Nice to meet you, ${firstName}. What do you make?`}
                  help="Pick the closest fit."
                >
                  <ChoiceGrid
                    labelledBy="q-role"
                    choices={ROLES}
                    selected={answers.role ? [answers.role] : []}
                    onPick={(v) => pickAndAdvance("role", v)}
                  />
                </Question>
              )}

              {step === "platforms" && (
                <Question
                  id="q-platforms"
                  title="Where will your clips go?"
                  help="Pick all that apply."
                >
                  <div role="group" aria-labelledby="q-platforms" className="flex flex-wrap gap-2.5">
                    {PLATFORMS.map((p, i) => {
                      const on = answers.platforms.includes(p.value);
                      return (
                        <Enter key={p.value} i={i} reduce={reduce}>
                          <button
                            type="button"
                            aria-pressed={on}
                            onClick={() =>
                              setAnswers((a) => ({
                                ...a,
                                platforms: on
                                  ? a.platforms.filter((x) => x !== p.value)
                                  : [...a.platforms, p.value],
                              }))
                            }
                            className={cn(
                              "group inline-flex h-12 items-center gap-2.5 rounded-full border pl-4 pr-5 text-[15px] font-medium transition-[background-color,border-color,color,transform] duration-200 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background",
                              on
                                ? "border-foreground bg-foreground text-background"
                                : "border-input bg-card hover:border-foreground/30"
                            )}
                          >
                            <PlatformIcon name={p.value as Platform} className="h-4 w-4" />
                            {p.label}
                            <Check
                              aria-hidden
                              className={cn(
                                "-mr-1 h-4 w-4 transition-[opacity,transform,width] duration-200",
                                on ? "w-4 scale-100 opacity-100" : "w-0 scale-50 opacity-0"
                              )}
                            />
                          </button>
                        </Enter>
                      );
                    })}
                  </div>
                </Question>
              )}

              {step === "goal" && (
                <Question
                  id="q-goal"
                  title="What matters most right now?"
                  help="Pick one."
                >
                  <ChoiceGrid
                    labelledBy="q-goal"
                    choices={GOALS}
                    selected={answers.goal ? [answers.goal] : []}
                    onPick={(v) => pickAndAdvance("goal", v)}
                  />
                </Question>
              )}

              {step === "source" && (
                <Question
                  id="q-source"
                  title="How did you hear about ClipForge?"
                  help="Optional. It helps us know where to show up."
                >
                  <div role="radiogroup" aria-labelledby="q-source" className="flex flex-wrap gap-2.5">
                    {SOURCES.map((s, i) => {
                      const on = answers.source === s.value;
                      return (
                        <Enter key={s.value} i={i} reduce={reduce}>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={on}
                            onClick={() => pickAndAdvance("source", s.value)}
                            className={cn(
                              "h-11 rounded-full border px-4 text-sm font-medium transition-[background-color,border-color,color,transform] duration-200 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background",
                              on
                                ? "border-foreground bg-foreground text-background"
                                : "border-input bg-card hover:border-foreground/30"
                            )}
                          >
                            {s.label}
                          </button>
                        </Enter>
                      );
                    })}
                  </div>
                  {saveError && (
                    <motion.div
                      role="alert"
                      initial={reduce ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.3, ease: EASE }}
                      className="mt-6 flex flex-col gap-3 rounded-2xl border border-destructive/25 bg-destructive/[0.07] p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <p className="min-w-0 flex-1 text-sm leading-snug text-destructive">{saveError}</p>
                      <button
                        type="button"
                        onClick={continueAnyway}
                        className="shrink-0 self-start rounded-full px-3 py-1.5 text-sm font-medium text-foreground underline decoration-foreground/30 underline-offset-4 transition-colors hover:decoration-foreground sm:self-auto"
                      >
                        Continue without saving
                      </button>
                    </motion.div>
                  )}
                </Question>
              )}

              {step === "done" && <Done name={firstName} reduce={reduce} />}
            </motion.section>
          </AnimatePresence>
        </div>

        {step !== "done" && (
          <footer className="mt-10 flex items-center justify-between border-t border-border pt-6">
            <button
              type="button"
              onClick={() => go(-1)}
              disabled={stepIndex === 0 || saving}
              className={cn(
                pill,
                "px-4 text-muted-foreground hover:bg-accent hover:text-foreground",
                stepIndex === 0 && "invisible"
              )}
            >
              <ArrowLeft className="h-4 w-4" />
              Back
            </button>
            <button
              type="button"
              onClick={() => void next()}
              disabled={!canContinue || saving}
              className={cn(
                pill,
                "min-w-[132px]",
                step === "name" || answered || (step === "source" && saving)
                  ? "bg-foreground text-background hover:bg-foreground/85 hover:shadow-[0_8px_20px_-8px_rgba(0,0,0,0.45)]"
                  : "border border-input bg-card text-foreground hover:border-foreground/30 hover:bg-accent"
              )}
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : step === "source" ? (
                answers.source ? "Finish" : "Skip and finish"
              ) : step === "name" || answered ? (
                <>
                  Continue
                  <ArrowRight className="h-4 w-4" />
                </>
              ) : (
                "Skip question"
              )}
            </button>
          </footer>
        )}
      </main>
    </div>
  );
}

function Progress({ index, total }: { index: number; total: number }) {
  const done = index >= total;
  return (
    <div
      role="progressbar"
      aria-label="Setup progress"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={Math.min(index + (done ? 0 : 1), total)}
      aria-valuetext={done ? "Finished" : `Question ${index + 1} of ${total}`}
      className="flex gap-1.5"
    >
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className="relative h-1 flex-1 overflow-hidden rounded-full bg-border">
          <motion.span
            className="absolute inset-0 origin-left rounded-full bg-primary-500"
            initial={false}
            animate={{ scaleX: i < index || done ? 1 : i === index ? 0.5 : 0 }}
            transition={{ duration: 0.5, ease: EASE }}
          />
        </span>
      ))}
    </div>
  );
}

function Question({
  id,
  title,
  help,
  children,
}: {
  id: string;
  title: string;
  help: string;
  children: ReactNode;
}) {
  return (
    <div>
      <h1 id={id} className="text-balance text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] sm:text-[32px]">
        {title}
      </h1>
      <p className="mt-3 text-[15px] text-muted-foreground">{help}</p>
      <div className="mt-8">{children}</div>
    </div>
  );
}

/** Staggered settle-in for a step's options. */
function Enter({ i, reduce, children }: { i: number; reduce: boolean; children: ReactNode }) {
  if (reduce) return <>{children}</>;
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: EASE, delay: 0.08 + i * 0.035 }}
    >
      {children}
    </motion.div>
  );
}

function ChoiceGrid({
  choices,
  selected,
  onPick,
  labelledBy,
}: {
  choices: Choice[];
  selected: string[];
  onPick: (value: string) => void;
  labelledBy: string;
}) {
  const reduce = useReducedMotion() ?? false;
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="grid gap-2.5 sm:grid-cols-2">
      {choices.map((c, i) => {
        const on = selected.includes(c.value);
        const Icon = c.icon;
        return (
          <Enter key={c.value} i={i} reduce={reduce}>
            <button
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onPick(c.value)}
              className={cn(
                "group relative flex w-full items-center gap-3.5 rounded-2xl border p-3.5 text-left transition-[background-color,border-color,box-shadow,transform] duration-200 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background",
                on
                  ? "border-foreground bg-accent shadow-[0_6px_16px_-10px_rgba(0,0,0,0.4)]"
                  : "border-input bg-card hover:border-foreground/30 hover:bg-accent/60"
              )}
            >
              {Icon && (
                <span
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors duration-200",
                    on ? "bg-primary-500 text-white" : "bg-muted text-foreground/80 group-hover:text-foreground"
                  )}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-medium leading-tight">{c.label}</span>
                {c.hint && (
                  <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{c.hint}</span>
                )}
              </span>
              <span
                aria-hidden
                className={cn(
                  "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-[background-color,border-color] duration-200",
                  on ? "border-foreground bg-foreground text-background" : "border-input"
                )}
              >
                <motion.span
                  initial={false}
                  animate={on ? { scale: 1, opacity: 1 } : { scale: 0.3, opacity: 0 }}
                  transition={{ type: "spring", stiffness: 520, damping: 26 }}
                >
                  <Check className="h-3 w-3" strokeWidth={3} />
                </motion.span>
              </span>
            </button>
          </Enter>
        );
      })}
    </div>
  );
}

function Done({ name, reduce }: { name: string; reduce: boolean }) {
  return (
    <div className="flex flex-col items-start">
      <svg viewBox="0 0 56 56" className="h-14 w-14" aria-hidden>
        <motion.circle
          cx="28"
          cy="28"
          r="26"
          className="fill-primary-500"
          initial={reduce ? false : { scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          style={{ transformOrigin: "28px 28px" }}
          transition={{ type: "spring", stiffness: 260, damping: 18 }}
        />
        <motion.path
          d="M17 29 L25 37 L40 20"
          fill="none"
          stroke="white"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={reduce ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.45, ease: EASE, delay: 0.25 }}
        />
      </svg>
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: EASE, delay: 0.35 }}
      >
        <h1 className="mt-8 text-balance text-[32px] font-semibold leading-[1.1] tracking-[-0.02em] sm:text-[40px]">
          You&apos;re all set, {name}.
        </h1>
        <p className="mt-3 max-w-[46ch] text-[15px] leading-relaxed text-muted-foreground">
          Paste a link to a long video and we&apos;ll find the moments worth
          posting.
        </p>
        <div className="mt-10 flex flex-wrap items-center gap-3">
          <Link
            href="/dashboard/new"
            className={cn(
              pill,
              "bg-foreground text-background hover:bg-foreground/85 hover:shadow-[0_8px_20px_-8px_rgba(0,0,0,0.45)]"
            )}
          >
            Make my first clips
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/dashboard"
            className={cn(pill, "px-4 text-muted-foreground hover:bg-accent hover:text-foreground")}
          >
            Go to dashboard
          </Link>
        </div>
      </motion.div>
    </div>
  );
}
