"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { AttachMenu } from "@/components/attach-menu";

/** Read by the New Project page to prefill the link after sign-in. */
export const PENDING_URL_KEY = "cf_pending_url";

/**
 * Shared state for every "paste a link" entry point on the landing page.
 * A pasted link is parked in sessionStorage so it survives sign-up/sign-in.
 */
export function useLinkIntake() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    createClient()
      .auth.getUser()
      .then(({ data: { user } }) => setSignedIn(Boolean(user)))
      .catch(() => {});
  }, []);

  const destination = signedIn ? "/dashboard/new" : "/signup";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = url.trim();
    if (value) {
      try {
        sessionStorage.setItem(PENDING_URL_KEY, value);
      } catch {
        // storage unavailable, the user can paste again
      }
    }
    router.push(destination);
  };

  const upload = () => router.push(destination);

  return { url, setUrl, submit, upload };
}

type LinkFieldProps = {
  id: string;
  intake: ReturnType<typeof useLinkIntake>;
  size?: "lg" | "md";
  className?: string;
  /** Bind Ctrl/Cmd+U to upload (one field per page). */
  shortcut?: boolean;
};

/**
 * The link field: an upload button leading, the URL input, and the submit
 * button trailing, all inside one pill.
 */
export function LinkField({ id, intake, size = "lg", className, shortcut }: LinkFieldProps) {
  const lg = size === "lg";
  // The full hint doesn't fit beside the button on a phone.
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setCompact(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return (
    <form
      onSubmit={intake.submit}
      className={cn(
        "flex w-full items-center gap-1 rounded-full border bg-card p-1.5 transition-colors focus-within:border-primary/60",
        lg ? "sm:p-2" : "",
        className
      )}
    >
      <AttachMenu
        onUpload={intake.upload}
        onPasteLink={intake.setUrl}
        shortcut={shortcut}
        className={lg ? "h-11 w-11 sm:h-12 sm:w-12" : "h-10 w-10"}
      />
      <label htmlFor={id} className="sr-only">
        Video link
      </label>
      <input
        id={id}
        type="url"
        inputMode="url"
        autoComplete="off"
        value={intake.url}
        onChange={(e) => intake.setUrl(e.target.value)}
        placeholder={compact ? "Paste a video link" : "Paste a video link or upload a file"}
        className={cn(
          "min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground",
          lg ? "h-11 text-[15px] sm:h-12 sm:text-base" : "h-10 text-[15px]"
        )}
      />
      <button
        type="submit"
        className={cn(
          "shrink-0 rounded-full bg-primary font-semibold text-primary-foreground transition-[background-color,transform] duration-150 hover:bg-primary-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[0.98]",
          lg ? "h-11 px-5 text-[15px] sm:h-12 sm:px-6" : "h-10 px-5 text-sm"
        )}
      >
        <span className="sm:hidden">Get clips</span>
        <span className="hidden sm:inline">Get free clips</span>
      </button>
    </form>
  );
}
