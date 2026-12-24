"use client";

import { useEffect, type RefObject } from "react";
import { useMotionValue, useScroll, type MotionValue } from "framer-motion";

export type ScrollRange = NonNullable<Parameters<typeof useScroll>[0]>["offset"];

/**
 * Runs from 0 to 1 while `target` moves through the given part of the
 * viewport, forwards and backwards with the page.
 *
 * It rests at 1, the finished picture, on the server, until the script has
 * run and for people who turned motion off. So whatever is drawn from it is
 * complete unless it is actively being played.
 */
export function useScrollPlay(
  target: RefObject<HTMLElement>,
  offset: ScrollRange
): MotionValue<number> {
  const { scrollYProgress } = useScroll({ target, offset });
  const play = useMotionValue(1);

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => play.set(still.matches ? 1 : scrollYProgress.get());
    sync();
    const stop = scrollYProgress.on("change", sync);
    still.addEventListener("change", sync);
    return () => {
      stop();
      still.removeEventListener("change", sync);
    };
  }, [play, scrollYProgress]);

  return play;
}
