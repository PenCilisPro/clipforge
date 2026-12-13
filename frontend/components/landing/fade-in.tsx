"use client";

import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";

export function FadeIn({
  children,
  delay = 0,
  className,
  y = 8,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  y?: number;
}) {
  const reduce = useReducedMotion();
  if (reduce) return <div className={className}>{children}</div>;
  return (
    <motion.div
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.4, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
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
