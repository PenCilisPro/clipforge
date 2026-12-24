"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { sendPasswordResetEmail } from "firebase/auth";
import { toast } from "sonner";
import { motion, useAnimationControls, useReducedMotion } from "framer-motion";
import { Check, Eye, EyeOff, Loader2 } from "lucide-react";

import { AuthShowcase } from "@/components/auth/auth-showcase";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { auth } from "@/lib/firebase";
import { cn } from "@/lib/utils";
import { authErrorMessage } from "@/lib/onboarding";
import { createClient } from "@/lib/supabase/client";

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52Z"
      />
    </svg>
  );
}

// HTML autofill hints for password managers (HTML spec tokens, not secrets):
// "new-password" prompts generation on signup, "current-password" offers
// the saved credential on login.
const PASSWORD_AUTOCOMPLETE_HINT = {
  signup: "new-password",
  login: "current-password",
} as const;

const EASE = [0.22, 1, 0.36, 1] as const;

/** Pill button in the page's ink color: black on light, white on dark. */
const pill =
  "inline-flex h-11 w-full items-center justify-center gap-2 rounded-full text-sm font-medium transition-[background-color,border-color,transform,box-shadow] duration-200 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background disabled:pointer-events-none disabled:opacity-50";

const field =
  "h-11 w-full rounded-xl border border-input bg-card px-3.5 text-[15px] shadow-[0_1px_2px_rgba(0,0,0,0.04)] outline-none transition-[border-color,box-shadow] duration-200 placeholder:text-muted-foreground/70 hover:border-foreground/25 focus:border-foreground/60 focus:ring-4 focus:ring-foreground/[0.06] aria-[invalid=true]:border-destructive";

/** Marks a new account so the dashboard sends it through /welcome. */
async function markOnboardingPending() {
  try {
    const supabase = createClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) return;
    await supabase
      .from("profiles")
      .update({ onboarding_status: "pending" })
      .eq("id", data.user.id);
  } catch {
    // Non-fatal: the direct redirect to /welcome still runs.
  }
}

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const reduce = useReducedMotion() ?? false;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shake = useAnimationControls();

  const isSignup = mode === "signup";
  const [agreed, setAgreed] = useState(false);
  const longEnough = password.length >= 8;

  // Surface OAuth errors coming back from /auth/callback (?error=oauth).
  useEffect(() => {
    if (typeof window !== "undefined" && window.location.search.includes("error=oauth")) {
      setError("Google sign-in didn't finish. Try again, or use email and password.");
    }
  }, []);

  function fail(message: string) {
    setError(message);
    if (!reduce) {
      void shake.start({
        x: [0, -6, 6, -3, 3, 0],
        transition: { duration: 0.36, ease: "easeInOut" },
      });
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (isSignup && !agreed) {
      fail("Accept the Terms and Privacy Policy to create your account.");
      return;
    }
    setLoading(true);

    try {
      const supabase = createClient();
      if (isSignup) {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        // Firebase signs the new user in as part of signUp; this covers the
        // rare case where the session didn't stick.
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (signInError) {
          toast.success("Account created", {
            description: "Log in with your email and password to continue.",
          });
          router.push("/login");
        } else {
          await markOnboardingPending();
          router.push("/welcome");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
        router.push("/dashboard");
      }
    } catch (err) {
      fail(authErrorMessage(err));
      setLoading(false);
    }
  }

  async function handleForgot() {
    setError(null);
    if (!email.trim()) {
      fail("Type your email above first, then choose Forgot password.");
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (err) {
      // Whether an account exists is nobody else's business: same answer.
      if (!/auth\/user-not-found/.test(String(err))) {
        fail(authErrorMessage(err));
        return;
      }
    }
    toast.success("Check your email", {
      description: "If that address has an account, a link to set a new password is on its way. The link works once and then expires.",
    });
  }

  async function handleGoogle() {
    setError(null);
    setOauthLoading(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
      });
      if (error) throw error;
      // signInWithPopup resolves once Firebase has signed the user in, so
      // navigate now. A first-ever Google sign-in is a new account.
      if ((data as { isNewUser?: boolean }).isNewUser) {
        await markOnboardingPending();
        router.push("/welcome");
      } else {
        router.push("/dashboard");
      }
    } catch (err) {
      fail(authErrorMessage(err, "Google sign-in failed. Try again."));
      setOauthLoading(false);
    }
  }

  const busy = loading || oauthLoading;

  // One entrance: the form's rows settle in, top to bottom, once.
  const item = (i: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 10, filter: "blur(4px)" },
          animate: { opacity: 1, y: 0, filter: "blur(0px)" },
          transition: { duration: 0.6, ease: EASE, delay: 0.05 + i * 0.05 },
        };

  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex min-h-screen flex-col px-6 sm:px-10">
        <header className="flex h-20 items-center justify-between">
          <Logo />
          <ThemeToggle />
        </header>

        <main className="flex flex-1 items-center justify-center pb-16">
          <div className="w-full max-w-[380px]">
            <motion.h1
              {...item(0)}
              className="text-[28px] font-semibold leading-tight tracking-[-0.02em]"
            >
              {isSignup ? "Create your account" : "Welcome back"}
            </motion.h1>
            <motion.p {...item(1)} className="mt-2 text-[15px] text-muted-foreground">
              {isSignup ? "Already have an account? " : "New to ClipForge? "}
              <Link
                href={isSignup ? "/login" : "/signup"}
                className="font-medium text-foreground underline decoration-foreground/30 underline-offset-4 transition-colors hover:decoration-foreground"
              >
                {isSignup ? "Log in" : "Create an account"}
              </Link>
            </motion.p>

            <motion.div {...item(2)} className="mt-8">
              <button
                type="button"
                onClick={handleGoogle}
                disabled={busy}
                className={cn(pill, "border border-input bg-card hover:border-foreground/30 hover:bg-accent")}
              >
                {oauthLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleIcon />}
                Continue with Google
              </button>
            </motion.div>

            <motion.div {...item(3)} className="my-6 flex items-center gap-3" aria-hidden>
              <span className="h-px flex-1 bg-border" />
              <span className="text-xs text-muted-foreground">or</span>
              <span className="h-px flex-1 bg-border" />
            </motion.div>

            <motion.form
              animate={shake}
              onSubmit={handleSubmit}
              className="space-y-4"
            >
              <Row anim={item(4)}>
                <label htmlFor="email" className="text-sm font-medium">
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  className={field}
                />
              </Row>

              <Row anim={item(5)}>
                <div className="flex items-baseline justify-between">
                  <label htmlFor="password" className="text-sm font-medium">
                    Password
                  </label>
                  {!isSignup && (
                    <button
                      type="button"
                      onClick={handleForgot}
                      className="text-[13px] text-muted-foreground underline decoration-foreground/30 underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    placeholder={isSignup ? "At least 8 characters" : "Your password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={8}
                    autoComplete={
                      isSignup
                        ? PASSWORD_AUTOCOMPLETE_HINT.signup
                        : PASSWORD_AUTOCOMPLETE_HINT.login
                    }
                    aria-describedby={isSignup ? "password-rule" : undefined}
                    className={cn(field, "pr-11")}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {isSignup && (
                  <p
                    id="password-rule"
                    className={cn(
                      "flex items-center gap-1.5 text-xs transition-colors duration-200",
                      longEnough ? "text-foreground" : "text-muted-foreground"
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-3.5 w-3.5 items-center justify-center rounded-full border transition-[background-color,border-color] duration-200",
                        longEnough ? "border-primary-500 bg-primary-500 text-white" : "border-muted-foreground/50"
                      )}
                    >
                      <Check
                        className={cn(
                          "h-2.5 w-2.5 transition-[opacity,transform] duration-200",
                          longEnough ? "scale-100 opacity-100" : "scale-50 opacity-0"
                        )}
                        strokeWidth={3}
                      />
                    </span>
                    8 or more characters
                  </p>
                )}
              </Row>

              {isSignup && (
                <Row anim={item(6)}>
                  <label className="flex cursor-pointer items-start gap-2.5 text-[13px] leading-snug text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={agreed}
                      onChange={(e) => setAgreed(e.target.checked)}
                      className="mt-px h-4 w-4 shrink-0 cursor-pointer rounded accent-[hsl(var(--foreground))]"
                    />
                    <span>
                      I agree to the{" "}
                      <Link href="/terms" className="text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground">
                        Terms of Service
                      </Link>{" "}
                      and{" "}
                      <Link href="/privacy" className="text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground">
                        Privacy Policy
                      </Link>
                      .
                    </span>
                  </label>
                </Row>
              )}

              {error && (
                <motion.p
                  role="alert"
                  initial={reduce ? false : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  transition={{ duration: 0.25, ease: EASE }}
                  className="rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] leading-snug text-destructive"
                >
                  {error}
                </motion.p>
              )}

              <Row anim={item(7)} className="pt-2">
                <button
                  type="submit"
                  disabled={busy}
                  className={cn(pill, "bg-foreground text-background hover:bg-foreground/85 hover:shadow-[0_8px_20px_-8px_rgba(0,0,0,0.45)]")}
                >
                  {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                  {isSignup ? (loading ? "Creating account…" : "Create account") : loading ? "Logging in…" : "Log in"}
                </button>
              </Row>
            </motion.form>
          </div>
        </main>
      </div>

      <aside className="sticky top-0 hidden h-screen p-3 lg:block">
        <motion.div
          className="h-full"
          initial={reduce ? false : { opacity: 0, scale: 0.985 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.9, ease: EASE }}
        >
          <AuthShowcase />
        </motion.div>
      </aside>
    </div>
  );
}

function Row({
  anim,
  className,
  children,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  anim: any;
  className?: string;
  children: ReactNode;
}) {
  return (
    <motion.div {...anim} className={cn("space-y-1.5", className)}>
      {children}
    </motion.div>
  );
}
