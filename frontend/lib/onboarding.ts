/**
 * Welcome questions asked once, right after an account is created.
 *
 * Answers live on the user's profile doc under `onboarding`, and
 * `onboarding_status` gates the redirect: "pending" (set at signup) sends the
 * user to /welcome; "complete" or "skipped" never does again. Accounts made
 * before this flow existed have no status and are left alone.
 */
import {
  Briefcase,
  Building2,
  GraduationCap,
  Mic,
  MonitorPlay,
  MoreHorizontal,
  Radio,
  Rocket,
  Clock3,
  Archive,
  Users,
  type LucideIcon,
} from "lucide-react";

export type OnboardingStatus = "pending" | "complete" | "skipped";

export interface Choice {
  value: string;
  label: string;
  hint?: string;
  icon?: LucideIcon;
}

export const ROLES: Choice[] = [
  { value: "podcaster", label: "Podcaster", hint: "Audio or video episodes", icon: Mic },
  { value: "youtuber", label: "YouTuber", hint: "Long-form uploads", icon: MonitorPlay },
  { value: "streamer", label: "Streamer", hint: "Live streams and VODs", icon: Radio },
  { value: "agency", label: "Editor or agency", hint: "Clipping for clients", icon: Briefcase },
  { value: "educator", label: "Coach or educator", hint: "Courses, webinars, talks", icon: GraduationCap },
  { value: "brand", label: "Brand or marketer", hint: "Company content", icon: Building2 },
  { value: "other", label: "Something else", icon: MoreHorizontal },
];

/** Platforms ClipForge publishes to (keys match PlatformIcon). */
export const PLATFORMS: Choice[] = [
  { value: "tiktok", label: "TikTok" },
  { value: "shorts", label: "YouTube Shorts" },
  { value: "instagram", label: "Instagram Reels" },
  { value: "facebook", label: "Facebook Reels" },
];

export const GOALS: Choice[] = [
  { value: "grow", label: "Grow my audience", hint: "More reach from every upload", icon: Rocket },
  { value: "time", label: "Save editing time", hint: "Stop cutting clips by hand", icon: Clock3 },
  { value: "backlog", label: "Repurpose old videos", hint: "Get value from the back catalog", icon: Archive },
  { value: "clients", label: "Deliver for clients", hint: "More clips, same team", icon: Users },
];

export const SOURCES: Choice[] = [
  { value: "search", label: "Google search" },
  { value: "tiktok", label: "TikTok" },
  { value: "youtube", label: "YouTube" },
  { value: "x", label: "X" },
  { value: "friend", label: "A friend or colleague" },
  { value: "ai", label: "ChatGPT or another AI" },
  { value: "other", label: "Somewhere else" },
];

export interface OnboardingAnswers {
  displayName: string;
  role: string | null;
  platforms: string[];
  goal: string | null;
  source: string | null;
}

/** Firebase error codes → sentences a person can act on. */
const AUTH_ERRORS: Record<string, string> = {
  "auth/email-already-in-use":
    "That email already has an account. Log in instead, or use a different email.",
  "auth/invalid-email": "That email address doesn't look right. Check it and try again.",
  "auth/weak-password": "Use a password with at least 8 characters.",
  "auth/invalid-credential": "Wrong email or password. Check both and try again.",
  "auth/wrong-password": "Wrong email or password. Check both and try again.",
  "auth/user-not-found": "No account uses that email. Check it, or create an account.",
  "auth/too-many-requests": "Too many attempts. Wait a minute, then try again.",
  "auth/network-request-failed": "Couldn't reach the server. Check your connection and try again.",
  "auth/popup-closed-by-user": "Google sign-in was closed before it finished. Try again when you're ready.",
  "auth/popup-blocked": "Your browser blocked the Google window. Allow pop-ups for this site and try again.",
};

export function authErrorMessage(err: unknown, fallback = "Something went wrong. Try again."): string {
  const raw = err instanceof Error ? err.message : typeof err === "object" && err && "message" in err ? String((err as { message: unknown }).message) : "";
  const code = raw.match(/auth\/[a-z-]+/)?.[0];
  if (code && AUTH_ERRORS[code]) return AUTH_ERRORS[code];
  return raw && !raw.startsWith("Firebase") ? raw : fallback;
}
