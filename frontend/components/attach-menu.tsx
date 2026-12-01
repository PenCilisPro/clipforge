"use client";

import { useEffect } from "react";
import { ClipboardPaste, HardDrive, Paperclip, Plus, Sparkles, type LucideIcon } from "lucide-react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

type Props = {
  /** Open the upload flow. */
  onUpload: () => void;
  /** Receives a link read from the clipboard. */
  onPasteLink: (url: string) => void;
  /** Optional: start from a sample video. */
  onSample?: () => void;
  /** Bind Ctrl/Cmd+U to upload. Give it to one menu per page only. */
  shortcut?: boolean;
  className?: string;
  iconClassName?: string;
};

const isMac = () =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * The "+" at the start of a link field: a small menu of ways to bring a
 * video in (upload, paste from clipboard, sample, Drive soon), in the
 * style of a chat composer's attach menu.
 */
export function AttachMenu({
  onUpload,
  onPasteLink,
  onSample,
  shortcut = false,
  className,
  iconClassName,
}: Props) {
  useEffect(() => {
    if (!shortcut) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "u") {
        e.preventDefault();
        onUpload();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcut, onUpload]);

  async function pasteFromClipboard() {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!/^https?:\/\/\S+$/i.test(text)) {
        toast.error("No link on your clipboard. Copy a video URL first.");
        return;
      }
      onPasteLink(text);
    } catch {
      toast.error("Clipboard access was blocked. Paste with Ctrl+V instead.");
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Add a video"
        className={cn(
          "grid shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-accent data-[state=open]:text-foreground",
          className
        )}
      >
        <Plus
          className={cn(
            "h-[18px] w-[18px] transition-transform duration-200 [[data-state=open]_&]:rotate-45",
            iconClassName
          )}
          strokeWidth={1.75}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        side="top"
        sideOffset={10}
        className="w-72 rounded-xl p-1.5 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.6)]"
      >
        <Item
          icon={Paperclip}
          label="Upload a video file"
          hint={shortcut ? (isMac() ? "⌘U" : "Ctrl+U") : undefined}
          onSelect={onUpload}
        />
        <Item icon={ClipboardPaste} label="Paste link from clipboard" onSelect={pasteFromClipboard} />
        {onSample && <Item icon={Sparkles} label="Try a sample video" onSelect={onSample} />}
        <DropdownMenuSeparator className="my-1.5" />
        <Item icon={HardDrive} label="Import from Google Drive" sub="Coming soon" disabled />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Item({
  icon: Icon,
  label,
  sub,
  hint,
  disabled,
  onSelect,
}: {
  icon: LucideIcon;
  label: string;
  sub?: string;
  hint?: string;
  disabled?: boolean;
  onSelect?: () => void;
}) {
  return (
    <DropdownMenuItem
      disabled={disabled}
      onSelect={onSelect}
      className="flex cursor-pointer items-start gap-3 rounded-lg px-2.5 py-2 text-sm"
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span>{label}</span>
        {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
      </span>
      {hint && <kbd className="mt-0.5 font-sans text-xs text-muted-foreground">{hint}</kbd>}
    </DropdownMenuItem>
  );
}
