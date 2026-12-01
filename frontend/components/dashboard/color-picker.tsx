"use client";

/**
 * Editor colour picker: a palette, any custom colour (native picker), a hex
 * field and the last few colours used. Always emits lowercase #rrggbb — the
 * only form the backend accepts (HEX_COLOR in backend/src/routes/clips.js).
 */
import { useEffect, useRef, useState } from "react";
import { Check, Pipette } from "lucide-react";

import { cn } from "@/lib/utils";

export const EDITOR_PALETTE = [
  "#ffffff",
  "#d4d4d8",
  "#71717a",
  "#111111",
  "#000000",
  "#ff7029",
  "#ff5d1c",
  "#ef4444",
  "#facc15",
  "#a3e635",
  "#22c55e",
  "#2dd4bf",
  "#67e8f9",
  "#3b82f6",
  "#1e1b4b",
  "#a78bfa",
  "#ec4899",
  "#f9a8d4",
];

const RECENT_KEY = "cf-recent-colors";
const RECENT_MAX = 6;

/** "#abc" / "abc" / "#AABBCC" → "#aabbcc"; anything else → null. */
export function normalizeHex(input: string): string | null {
  const raw = input.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(raw)) return `#${raw.split("").map((c) => c + c).join("")}`;
  if (/^[0-9a-f]{6}$/.test(raw)) return `#${raw}`;
  return null;
}

function readRecent(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.map(String).filter((c) => normalizeHex(c)).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

function rememberColor(color: string) {
  try {
    const next = [color, ...readRecent().filter((c) => c !== color)].slice(0, RECENT_MAX);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event("cf-recent-colors"));
  } catch {
    // storage unavailable: recent colours are a convenience only
  }
}

export function ColorPicker({
  value,
  onChange,
  label,
  palette = EDITOR_PALETTE,
  size = "md",
  defaultHint,
}: {
  value: string;
  onChange: (color: string) => void;
  /** Accessible name, e.g. "Caption colour". */
  label: string;
  palette?: string[];
  size?: "sm" | "md";
  /** Swatch that means "template default" (labelled as such). */
  defaultHint?: string;
}) {
  const current = normalizeHex(value) ?? "#ffffff";
  const [hex, setHex] = useState(current);
  const [recent, setRecent] = useState<string[]>([]);
  const pickedRef = useRef<string | null>(null);

  useEffect(() => setHex(current), [current]);

  useEffect(() => {
    const sync = () => setRecent(readRecent());
    sync();
    window.addEventListener("cf-recent-colors", sync);
    return () => window.removeEventListener("cf-recent-colors", sync);
  }, []);

  const swatch = size === "sm" ? "h-6 w-6" : "h-7 w-7";
  const isCustom = !palette.includes(current);

  function choose(color: string, remember: boolean) {
    onChange(color);
    if (remember) rememberColor(color);
  }

  function commitHex() {
    const next = normalizeHex(hex);
    if (next) {
      setHex(next);
      if (next !== current) choose(next, true);
    } else {
      setHex(current);
    }
  }

  const renderSwatch = (color: string, title?: string) => {
    const selected = current === color;
    return (
      <button
        key={color}
        type="button"
        onClick={() => choose(color, false)}
        aria-label={title ?? `${label} ${color}`}
        aria-pressed={selected}
        title={title ?? color}
        className={cn(
          swatch,
          "relative grid place-items-center rounded-full border transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
          selected
            ? "scale-110 border-primary ring-2 ring-primary/40"
            : "border-white/20 hover:scale-105"
        )}
        style={{ backgroundColor: color }}
      >
        {selected && (
          <Check
            className="h-3.5 w-3.5"
            strokeWidth={3}
            style={{ color: luminance(color) > 0.55 ? "#111" : "#fff" }}
          />
        )}
      </button>
    );
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-2">
        {palette.map((c) => renderSwatch(c, c === defaultHint ? "Template default" : undefined))}
        {/* Any colour: the native picker, drawn as a spectrum swatch */}
        <label
          className={cn(
            swatch,
            "relative cursor-pointer overflow-hidden rounded-full border transition-transform focus-within:ring-2 focus-within:ring-primary",
            isCustom ? "scale-110 border-primary ring-2 ring-primary/40" : "border-white/20 hover:scale-105"
          )}
          style={{
            background: isCustom
              ? current
              : "conic-gradient(#ef4444, #facc15, #22c55e, #2dd4bf, #3b82f6, #a78bfa, #ec4899, #ef4444)",
          }}
          title="Custom colour"
        >
          <input
            type="color"
            value={current}
            onChange={(e) => {
              const next = normalizeHex(e.target.value);
              if (next) {
                pickedRef.current = next;
                onChange(next);
              }
            }}
            onBlur={() => {
              if (pickedRef.current) rememberColor(pickedRef.current);
              pickedRef.current = null;
            }}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            aria-label={`${label}: custom colour`}
          />
          {isCustom && (
            <Check
              className="pointer-events-none absolute left-1/2 top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2"
              strokeWidth={3}
              style={{ color: luminance(current) > 0.55 ? "#111" : "#fff" }}
            />
          )}
        </label>
      </div>

      <div className="flex items-center gap-2">
        <div className="flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.04] pl-2 pr-1 focus-within:border-primary/60">
          <Pipette className="h-3.5 w-3.5 text-zinc-400" aria-hidden />
          <input
            value={hex}
            onChange={(e) => setHex(e.target.value)}
            onBlur={commitHex}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitHex();
              }
            }}
            spellCheck={false}
            maxLength={7}
            aria-label={`${label}: hex code`}
            className="w-[4.5rem] bg-transparent font-mono text-xs uppercase tabular-nums text-zinc-100 outline-none"
          />
        </div>
        {recent.length > 0 && (
          <div className="flex items-center gap-1.5" aria-label="Recent colours">
            {recent.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => choose(c, true)}
                aria-label={`${label}: recent ${c}`}
                title={c}
                className={cn(
                  "h-5 w-5 rounded-full border transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  current === c ? "border-primary ring-1 ring-primary/50" : "border-white/20"
                )}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Relative luminance (0-1) for picking a readable check mark. */
function luminance(hex: string): number {
  const n = normalizeHex(hex) ?? "#000000";
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(n.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
