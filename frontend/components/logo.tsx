"use client";

import Link from "next/link";

import { useBranding } from "@/lib/branding";
import { cn } from "@/lib/utils";

/** The ClipForge mark: white bolt on an orange tile (same art as app/icon.svg). */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      aria-hidden
      className={cn("h-8 w-8 shrink-0", className)}
    >
      <rect width="64" height="64" rx="14" className="fill-primary" />
      <path d="M35.5 6 L14 37 H28.5 L25.5 58 L50 25 H34.5 Z" fill="#ffffff" />
    </svg>
  );
}

export function Logo({
  className,
  href = "/",
  textClassName,
}: {
  className?: string;
  href?: string;
  textClassName?: string;
}) {
  const { logoUrl } = useBranding();

  return (
    <Link
      href={href}
      className={cn(
        "flex items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
    >
      {logoUrl ? (
        // Custom branding uploaded from the admin page (https enforced there).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoUrl}
          alt="ClipForge"
          className="h-8 w-8 rounded-lg object-contain"
        />
      ) : (
        <LogoMark />
      )}
      <span
        className={cn(
          "text-lg font-bold tracking-tight text-foreground",
          textClassName
        )}
      >
        ClipForge
      </span>
    </Link>
  );
}
