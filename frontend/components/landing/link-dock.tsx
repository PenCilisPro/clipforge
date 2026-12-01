"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

import { LinkField, useLinkIntake } from "@/components/landing/link-intake";

const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Floating link field pinned to the bottom of the viewport. It appears once
 * the hero's field has scrolled out of view, and steps aside while the final
 * call to action (which has its own button) is on screen.
 */
export function LinkDock() {
  const reduce = useReducedMotion();
  const intake = useLinkIntake();
  const [pastHero, setPastHero] = useState(false);
  const [atEnd, setAtEnd] = useState(false);

  useEffect(() => {
    const hero = document.getElementById("hero-intake");
    const end = document.getElementById("final-cta");
    const observers: IntersectionObserver[] = [];

    if (hero) {
      const o = new IntersectionObserver(([entry]) => {
        // Only "past" once it has left through the top, not before it loads in.
        setPastHero(!entry.isIntersecting && entry.boundingClientRect.top < 0);
      });
      o.observe(hero);
      observers.push(o);
    }
    if (end) {
      const o = new IntersectionObserver(
        ([entry]) =>
          setAtEnd(entry.isIntersecting || entry.boundingClientRect.top < 0),
        { rootMargin: "0px 0px -120px 0px" }
      );
      o.observe(end);
      observers.push(o);
    }
    return () => observers.forEach((o) => o.disconnect());
  }, []);

  const show = pastHero && !atEnd;

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="link-dock"
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 24, filter: "blur(6px)" }}
          animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: 24, filter: "blur(6px)" }}
          transition={{ duration: 0.35, ease: EASE }}
          className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 sm:bottom-6"
        >
          <div className="w-full max-w-xl rounded-full shadow-[0_18px_40px_-12px_rgba(0,0,0,0.55)] backdrop-blur-md">
            <LinkField id="dock-url" intake={intake} size="md" className="bg-card/90" />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
