"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Bot,
  CalendarClock,
  Clapperboard,
  Link2,
  MessageSquare,
  PlusCircle,
  ShieldCheck,
  Tag,
} from "lucide-react";

import { ThemeToggle } from "@/components/theme-toggle";
import { Logo } from "@/components/logo";
import { UserMenu } from "@/components/dashboard/user-menu";
import { Button } from "@/components/ui/button";
import { isAdminEmail } from "@/lib/admin";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  // The first tab users see after login — the New Project page.
  { label: "New Project", href: "/dashboard/new", icon: PlusCircle },
  { label: "Projects", href: "/dashboard", icon: Clapperboard },
  { label: "Analytics", href: "/dashboard/analytics", icon: BarChart3 },
  { label: "Calendar", href: "/dashboard/calendar", icon: CalendarClock },
  { label: "AI Assistant", href: "/dashboard/assistant", icon: Bot },
  { label: "Connections", href: "/dashboard/connections", icon: Link2 },
  { label: "Feedback", href: "/dashboard/feedback", icon: MessageSquare },
];

const ADMIN_NAV_ITEM = { label: "Admin", href: "/admin", icon: ShieldCheck };

export interface ShellUser {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface ShellProfile {
  plan: string;
  creditsRemaining: number;
}

export function DashboardShell({
  user,
  profile,
  children,
}: {
  user: ShellUser;
  profile: ShellProfile;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const navItems = isAdminEmail(user.email) ? [...NAV_ITEMS, ADMIN_NAV_ITEM] : NAV_ITEMS;

  // The clip editor is a full-screen, distraction-free workspace (like the
  // big streaming platforms' editors): render it without the dashboard
  // sidebar/header, with its own dark chrome.
  const isClipEditor =
    /^\/dashboard\/projects\/[^/]+\/clips\/[^/]+\/?$/.test(pathname ?? "");
  if (isClipEditor) {
    return <div className="min-h-screen bg-[#101013] text-[#f4f4f5]">{children}</div>;
  }

  return (
    <div className="flex min-h-screen">
      {/* Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r bg-card md:flex">
        <div className="flex h-14 items-center px-5">
          <Logo href="/dashboard" />
        </div>
        <nav className="flex-1 space-y-0.5 px-3 py-2">
          {navItems.map((item) => {
            const active =
              item.href === "/dashboard"
                ? pathname === "/dashboard"
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-accent text-foreground shadow-[inset_0_0_0_1px_hsl(var(--border))]"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="p-3">
          <div className="rounded-xl border p-3">
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-muted-foreground">Minutes left</span>
              <span className="text-xs capitalize text-muted-foreground">
                {profile.plan}
              </span>
            </div>
            <p className="mt-1 font-mono text-lg tabular-nums text-foreground">
              {profile.creditsRemaining.toLocaleString("en-US")}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              1 credit is 1 minute of video
            </p>
          </div>
          <div className="mt-3 flex gap-3 px-1 text-xs text-muted-foreground">
            <Link href="/privacy" className="hover:text-foreground">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-foreground">
              Terms
            </Link>
            <Link href="/pricing" className="hover:text-foreground">
              Pricing
            </Link>
          </div>
        </div>
      </aside>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b bg-background/90 px-4 backdrop-blur md:px-6">
          <div className="flex items-center gap-2">
            {/* Sidebar (and its logo) is hidden on mobile — keep the brand visible */}
            <Logo href="/dashboard" className="md:hidden" />
            {/* Mobile nav */}
            <nav className="flex items-center gap-1 md:hidden">
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "rounded-md p-2",
                    (item.href === "/dashboard"
                      ? pathname === "/dashboard"
                      : pathname.startsWith(item.href))
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground"
                  )}
                >
                  <item.icon className="h-5 w-5" />
                </Link>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm" className="px-2 sm:px-3">
              <Link href="/pricing">
                <Tag className="h-4 w-4" />
                <span className="hidden sm:inline">Pricing</span>
              </Link>
            </Button>
            <ThemeToggle />
            <UserMenu user={user} />
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
