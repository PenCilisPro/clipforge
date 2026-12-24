"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Fades its content in the first time it scrolls into view.
 *
 * The page arrives with everything visible. Only once this script runs does
 * it hide what is still below the screen, so a slow or failed script, or
 * motion turned off, never leaves a blank page.
 */
export function FadeIn({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<"still" | "waiting" | "shown">("still");

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    setPhase("waiting");
    const io = new IntersectionObserver(
      ([entry]) => {
        // Also when a jump link has already carried the visitor past it.
        if (!entry.isIntersecting && entry.boundingClientRect.top > 0) return;
        setPhase("shown");
        io.disconnect();
      },
      { rootMargin: "0px 0px -80px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={cn(
        className,
        phase === "waiting" && "translate-y-2 opacity-0",
        phase === "shown" && "transition-[opacity,transform] duration-500"
      )}
      style={phase === "shown" && delay ? { transitionDelay: `${delay}s` } : undefined}
    >
      {children}
    </div>
  );
}

/** Shared section heading: bold title, supporting line. */
export function SectionHeading({
  title,
  description,
  className,
  center = false,
}: {
  title: string;
  description?: string;
  className?: string;
  center?: boolean;
}) {
  return (
    <FadeIn className={center ? `mx-auto max-w-3xl text-center ${className ?? ""}` : className}>
      <h2
        className={`${center ? "mx-auto " : ""}max-w-3xl text-balance text-[34px] font-bold leading-[1.08] tracking-[-0.03em] md:text-[48px]`}
      >
        {title}
      </h2>
      {description && (
        <p
          className={`mt-5 ${center ? "mx-auto " : ""}max-w-2xl text-lg leading-8 text-muted-foreground`}
        >
          {description}
        </p>
      )}
    </FadeIn>
  );
}
