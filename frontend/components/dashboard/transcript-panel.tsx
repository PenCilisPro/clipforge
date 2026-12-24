"use client";

/**
 * The clip's words as text. Select some and delete them, and the video loses
 * the same stretch; deleted words stay in place, struck through, to bring back.
 *
 * Selection is the browser's own (drag, double-click, long-press on a phone),
 * mapped to whole words, plus click / Shift+click / arrow keys.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { RotateCcw, Trash2 } from "lucide-react";

import { wordGap } from "@/lib/caption-text";
import { cn } from "@/lib/utils";
import { isCut, type Range, type SpokenWord } from "@/lib/word-cuts";

type Span = { anchor: number; focus: number };

/** A pause this long starts a new paragraph (seconds). */
const PARAGRAPH_PAUSE = 0.9;

const clock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, "0")}`;
};

export function TranscriptPanel({
  words,
  cuts,
  clipStart,
  keptSeconds,
  playing,
  playhead,
  videoRef,
  onSeek,
  onDelete,
  onRestore,
}: {
  words: SpokenWord[];
  cuts: Range[];
  clipStart: number;
  keptSeconds: number;
  playing: boolean;
  /** Source seconds. */
  playhead: number;
  videoRef: RefObject<HTMLVideoElement | null>;
  onSeek: (time: number) => void;
  /** Return false when the words can't go (the clip would get too short). */
  onDelete: (from: number, to: number) => boolean;
  onRestore: (from: number, to: number) => void;
}) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [sel, setSel] = useState<Span | null>(null);
  // Where the arrow keys carry on after a delete.
  const lastRef = useRef(0);

  const gone = useMemo(() => words.map((w) => isCut(w, cuts)), [words, cuts]);
  const goneCount = gone.filter(Boolean).length;
  const from = sel ? Math.min(sel.anchor, sel.focus) : -1;
  const to = sel ? Math.min(Math.max(sel.anchor, sel.focus), words.length - 1) : -1;
  const picked = sel ? gone.slice(from, to + 1) : [];
  const canDelete = picked.some((g) => !g);
  const canRestore = picked.some(Boolean);

  // Trimming the clip renumbers the words.
  useEffect(() => setSel(null), [words]);

  const spanOf = (node: Node | null) =>
    (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>("[data-word]") ?? null;

  // Follow the browser's own text selection while it covers our words.
  useEffect(() => {
    const onChange = () => {
      const box = boxRef.current;
      const s = document.getSelection();
      if (!box || !s || s.isCollapsed || s.rangeCount === 0) return;
      const range = s.getRangeAt(0);
      if (!box.contains(range.commonAncestorContainer)) return;
      const hit: number[] = [];
      box.querySelectorAll<HTMLElement>("[data-word]").forEach((el) => {
        const text = el.firstChild;
        if (!text || !range.intersectsNode(text)) return;
        // Touching a word's edge is not selecting it.
        if (range.endContainer === text && range.endOffset === 0) return;
        if (range.startContainer === text && range.startOffset === text.textContent?.length) return;
        hit.push(Number(el.dataset.word));
      });
      if (hit.length) setSel({ anchor: hit[0], focus: hit[hit.length - 1] });
    };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, []);

  // Mark the spoken word straight on the element: re-rendering the editor on
  // every frame of playback would stutter.
  useEffect(() => {
    let raf = 0;
    let shown = -1;
    const mark = () => {
      const t = playing && videoRef.current ? videoRef.current.currentTime : playhead;
      const now = words.findIndex((w) => t >= w.start - 0.02 && t < w.end + 0.02);
      if (now !== shown) {
        const at = (i: number) => boxRef.current?.querySelector<HTMLElement>(`[data-word="${i}"]`);
        boxRef.current?.querySelector("[data-now]")?.removeAttribute("data-now");
        const el = now >= 0 ? at(now) : null;
        el?.setAttribute("data-now", "");
        if (playing) el?.scrollIntoView({ block: "nearest" });
        shown = now;
      }
      if (playing) raf = requestAnimationFrame(mark);
    };
    mark();
    return () => cancelAnimationFrame(raf);
  }, [playing, playhead, words, gone, videoRef]);

  const clear = () => {
    document.getSelection()?.removeAllRanges();
    setSel(null);
  };

  const remove = () => {
    if (!sel || !canDelete) return;
    lastRef.current = to;
    if (onDelete(from, to)) clear();
  };

  const restore = () => {
    if (!sel || !canRestore) return;
    lastRef.current = to;
    onRestore(from, to);
    clear();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Delete" || e.key === "Backspace") {
      // Never falls through to the timeline's Delete, which drops a whole section.
      e.preventDefault();
      e.stopPropagation();
      remove();
    } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      e.stopPropagation();
      const step = e.key === "ArrowRight" ? 1 : -1;
      const next = Math.min(words.length - 1, Math.max(0, (sel ? sel.focus : lastRef.current) + step));
      document.getSelection()?.removeAllRanges();
      setSel({ anchor: e.shiftKey && sel ? sel.anchor : next, focus: next });
      boxRef.current?.querySelector(`[data-word="${next}"]`)?.scrollIntoView({ block: "nearest" });
      if (!e.shiftKey && !gone[next]) onSeek(words[next].start);
    } else if (e.key === "Escape" && sel) {
      e.stopPropagation();
      clear();
    }
  };

  if (words.length === 0) {
    return (
      <p className="text-xs leading-relaxed text-zinc-400">
        No words were found in this part of the video, so there is nothing to cut here. You can still cut it on the
        timeline.
      </p>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <p className="shrink-0 text-xs leading-relaxed text-zinc-400">
        Select words and press Delete. The video is cut to match.
      </p>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault() /* keep the text selected */}
          onClick={remove}
          disabled={!canDelete}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-white/10 px-2.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-destructive/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
        >
          <Trash2 className="h-3.5 w-3.5" /> Delete
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={restore}
          disabled={!canRestore}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-white/10 px-2.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Restore
        </button>
        <span className="ml-auto whitespace-nowrap text-[11px] tabular-nums text-zinc-400" aria-live="polite">
          {goneCount > 0 ? `${goneCount} deleted · ` : ""}
          {clock(keptSeconds)} left
        </span>
      </div>

      <div
        ref={boxRef}
        tabIndex={0}
        role="group"
        aria-label="Words in this clip. Arrow keys move, Shift and arrow keys select, Delete cuts the video."
        onKeyDown={onKeyDown}
        className="min-h-0 flex-1 cursor-text select-text overflow-y-auto rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2.5 text-[15px] leading-[1.75] text-zinc-200 outline-none selection:bg-primary/40 focus-visible:border-primary/60"
      >
        {words.map((w, i) => {
          const pause = i > 0 ? w.start - words[i - 1].end : 0;
          return (
            <span key={`${i}-${w.start}`}>
              {i === 0 || pause > PARAGRAPH_PAUSE ? (
                <span
                  aria-hidden
                  className={cn("block select-none text-[11px] leading-5 tabular-nums text-zinc-500", i > 0 && "pt-2")}
                >
                  {clock(w.start - clipStart)}
                </span>
              ) : (
                wordGap(words[i - 1].word, w.word)
              )}
              <span
                data-word={i}
                onClick={(e) => {
                  const s = document.getSelection();
                  // The end of a drag also clicks; the drag already chose.
                  if (s && !s.isCollapsed && !e.shiftKey) return;
                  if (e.shiftKey) s?.removeAllRanges();
                  setSel((prev) => ({ anchor: e.shiftKey && prev ? prev.anchor : i, focus: i }));
                  if (!e.shiftKey && !gone[i]) onSeek(w.start);
                }}
                className={cn(
                  "rounded-[3px] py-0.5 transition-colors hover:bg-white/10 data-[now]:text-white data-[now]:ring-1 data-[now]:ring-white/50",
                  gone[i] && "text-zinc-500 line-through decoration-zinc-400",
                  i >= from && i <= to && "bg-primary/40 text-white hover:bg-primary/40"
                )}
              >
                {w.word.trim()}
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
