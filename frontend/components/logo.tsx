"use client";

import Link from "next/link";

import { useBranding } from "@/lib/branding";
import { cn } from "@/lib/utils";

/** Flat mark: a vertical 9:16 frame with a burned-in caption bar. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className={cn("h-6 w-6 shrink-0", className)}
    >
      <rect x="6" y="2" width="12" height="20" rx="3" className="fill-primary" />
      <rect x="8.5" y="15" width="7" height="2.5" rx="1" className="fill-[#171717]" />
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
        "flex items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
    >
      {logoUrl ? (
        // Custom branding uploaded from the admin page (https enforced there).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoUrl}
          alt="ClipForge"
          className="h-7 w-7 rounded-md object-contain"
        />
      ) : (
        <LogoMark />
      )}
      <span
        className={cn(
          "text-[17px] font-semibold leading-none text-foreground",
          textClassName
        )}
      >
        ClipForge
      </span>
    </Link>
  );
}
