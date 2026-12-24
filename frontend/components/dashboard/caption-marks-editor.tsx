"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { cleanMarks, EMOJI_RE, keywordColor, MAX_MARKS, type CaptionMark } from "@/lib/caption-text";
import { cn } from "@/lib/utils";

const field =
  "min-w-0 rounded-md border border-white/10 bg-white/[0.04] px-2 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-primary-500 focus:outline-none";

/** Keywords drawn in color and the emoji that show with them, for one clip. */
export function CaptionMarksEditor({
  marks,
  captionStyle,
  isInCaptions,
  onChange,
}: {
  marks: CaptionMark[];
  captionStyle: string;
  /** Does the text appear in the captions as they are now? */
  isInCaptions: (text: string) => boolean;
  onChange: (marks: CaptionMark[]) => void;
}) {
  const [text, setText] = useState("");
  const [emoji, setEmoji] = useState("");

  const patch = (i: number, change: Partial<CaptionMark>) =>
    onChange(marks.map((m, j) => (j === i ? { ...m, ...change } : m)).filter((m) => m.highlight || m.emoji));

  const badEmoji = emoji.trim() !== "" && !EMOJI_RE.test(emoji.trim());
  const missing = text.trim() !== "" && !isInCaptions(text);

  function add() {
    if (!text.trim() || badEmoji || missing) return;
    onChange(cleanMarks([{ text, highlight: true, emoji: emoji.trim() || null }, ...marks]));
    setText("");
    setEmoji("");
  }

  return (
    <div className="border-t border-white/10 pt-4">
      <div className="flex items-center justify-between pb-2">
        <p className="text-xs font-medium text-zinc-400">Key words and emoji</p>
        {marks.length > 0 && (
          <button
            onClick={() => onChange([])}
            className="rounded-md px-2 py-1 text-[11px] font-medium text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
          >
            Remove all
          </button>
        )}
      </div>

      <ul className="space-y-1.5">
        {marks.map((m, i) => (
          <li key={m.text} className="flex items-center gap-1.5">
            <button
              role="switch"
              aria-checked={m.highlight}
              aria-label={`Color "${m.text}"`}
              title={m.highlight ? "Colored. Click for the normal color" : "Normal color. Click to color it"}
              onClick={() => patch(i, { highlight: !m.highlight })}
              disabled={m.highlight && !m.emoji}
              className={cn(field, "flex-1 truncate text-left", !isInCaptions(m.text) && "line-through opacity-50")}
              style={m.highlight ? { color: keywordColor(captionStyle) } : undefined}
            >
              {m.text}
            </button>
            <input
              defaultValue={m.emoji ?? ""}
              key={m.emoji ?? "none"}
              onBlur={(e) => {
                const next = e.currentTarget.value.trim();
                if (next === (m.emoji ?? "")) return;
                if (next && !EMOJI_RE.test(next)) e.currentTarget.value = m.emoji ?? "";
                else patch(i, { emoji: next || null });
              }}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              aria-label={`Emoji for "${m.text}"`}
              placeholder="–"
              className={cn(field, "w-11 text-center")}
            />
            <button
              onClick={() => onChange(marks.filter((_, j) => j !== i))}
              aria-label={`Remove "${m.text}"`}
              className="rounded-md p-1.5 text-zinc-500 hover:bg-white/10 hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>

      {marks.length < MAX_MARKS && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
          className="mt-1.5 flex items-center gap-1.5"
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={60}
            placeholder="Word from the captions"
            aria-label="Word to color"
            className={cn(field, "flex-1")}
          />
          <input
            value={emoji}
            onChange={(e) => setEmoji(e.target.value)}
            placeholder="🙂"
            aria-label="Emoji for the new word"
            aria-invalid={badEmoji}
            className={cn(field, "w-11 text-center", badEmoji && "border-red-500/60")}
          />
          <button
            type="submit"
            disabled={!text.trim() || badEmoji || missing}
            className="rounded-md bg-primary-500/20 px-2.5 py-1.5 text-[11px] font-medium text-primary-200 hover:bg-primary-500/30 disabled:opacity-40"
          >
            Add
          </button>
        </form>
      )}
      <p className="pt-1.5 text-xs text-zinc-400">
        {badEmoji
          ? "Use a single emoji in the small box"
          : missing
            ? "That isn't in this clip's captions"
            : "Click a word to switch its color. The finished video draws its emoji in a rounder 3D style"}
      </p>
    </div>
  );
}
