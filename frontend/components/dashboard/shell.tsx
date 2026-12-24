"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BarChart3,
  Bot,
  CalendarClock,
  ChevronsUpDown,
  Crown,
  House,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  PlusCircle,
  Settings,
  ShieldCheck,
  Share2,
  Wallet,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { ThemeToggle } from "@/components/theme-toggle";
import { Logo } from "@/components/logo";
import { UserMenu } from "@/components/dashboard/user-menu";
import { NotificationsBell } from "@/components/dashboard/notifications-bell";
import { FeedbackDialog } from "@/components/dashboard/feedback-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

type NavItem = { label: string; href: string; icon: LucideIcon };

// Grouped by what the creator is doing: making clips, then getting them out.
const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Create",
    items: [
      { label: "Home", href: "/dashboard", icon: House },
      { label: "New project", href: "/dashboard/new", icon: Plus },
      { label: "AI Assistant", href: "/dashboard/assistant", icon: Bot },
    ],
  },
  {
    label: "Post",
    items: [
      { label: "Calendar", href: "/dashboard/calendar", icon: CalendarClock },
      { label: "Analytics", href: "/dashboard/analytics", icon: BarChart3 },
      { label: "Social accounts", href: "/dashboard/connections", icon: Share2 },
    ],
  },
];

const FOOTER_ITEMS: NavItem[] = [
  { label: "Feedback", href: "/dashboard/feedback", icon: MessageSquare },
  { label: "Settings", href: "/dashboard/settings", icon: Settings },
];

const ADMIN_NAV_ITEM: NavItem = { label: "Admin", href: "/admin", icon: ShieldCheck };
const COLLAPSE_KEY = "cf_sidebar_collapsed";

export interface ShellUser {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  /** Shows the Admin link. The API does the real check. */
  admin?: boolean;
}

export interface ShellProfile {
  plan: string;
  creditsRemaining: number;
  /** Still loading: show placeholders, not "0 credits / free". */
  loading?: boolean;
}

function Pending({ className }: { className?: string }) {
  return (
    <span
      aria-label="Loading"
      className={`inline-block h-3 animate-pulse rounded bg-muted-foreground/20 ${className ?? "w-6"}`}
    />
  );
}

function Avatar({ user, size = 36 }: { user: ShellUser; size?: number }) {
  const initials = user.displayName
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return user.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={user.avatarUrl}
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className="flex shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground"
      style={{ width: size, height: size }}
    >
      {initials}
    </span>
  );
}

/** Account card at the top of the sidebar: who you are, plan, credits. */
function AccountCard({
  user,
  profile,
  collapsed,
}: {
  user: ShellUser;
  profile: ShellProfile;
  collapsed: boolean;
}) {
  const router = useRouter();
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  async function signOut() {
    await createClient().auth.signOut();
    toast.success("Signed out");
    router.push("/");
    router.refresh();
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Account menu"
            className={cn(
              "flex w-full items-center gap-3 rounded-xl border bg-background/40 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              collapsed ? "justify-center border-transparent bg-transparent p-1" : "p-2.5"
            )}
          >
            <Avatar user={user} size={collapsed ? 32 : 36} />
            {!collapsed && (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">
                    {user.displayName}
                  </span>
                  <span className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Zap className="h-3 w-3 text-primary" />
                      {profile.loading ? <Pending /> : profile.creditsRemaining}
                    </span>
                    {profile.loading ? (
                      <Pending className="w-9" />
                    ) : (
                      <span className="rounded-md bg-muted px-1.5 py-px text-[11px] font-medium capitalize text-foreground">
                        {profile.plan}
                      </span>
                    )}
                  </span>
                </span>
                <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
              </>
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side={collapsed ? "right" : "bottom"} className="w-60">
          <DropdownMenuLabel>
            <p className="truncate text-sm font-medium">{user.displayName}</p>
            <p className="truncate text-xs font-normal text-muted-foreground">{user.email}</p>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => router.push("/dashboard/settings")}>
            <Settings /> Account settings
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => router.push("/dashboard/billing")}>
            <Wallet /> Billing and credits
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setFeedbackOpen(true)}>
            <MessageSquare /> Send feedback
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={signOut}>
            <LogOut /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />
    </>
  );
}

function NavLink({
  item,
  active,
  collapsed,
  badge,
}: {
  item: NavItem;
  active: boolean;
  collapsed: boolean;
  badge?: React.ReactNode;
}) {
  return (
    <Link
      href={item.href}
      title={collapsed ? item.label : undefined}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex h-9 items-center gap-3 rounded-lg text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        collapsed ? "justify-center px-0" : "px-2.5",
        active
          ? "bg-accent font-medium text-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
      )}
    >
      <item.icon
        className={cn("h-[18px] w-[18px] shrink-0", active && "text-primary")}
        strokeWidth={1.75}
      />
      {!collapsed && <span className="truncate">{item.label}</span>}
      {!collapsed && badge && <span className="ml-auto">{badge}</span>}
    </Link>
  );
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
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const isAdmin = Boolean(user.admin);
  // Unknown while loading: hide the Upgrade link rather than flash it at Pro users.
  const isFree = !profile.loading && (profile.plan || "free").toLowerCase() === "free";

  const isActive = (href: string) =>
    href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(href);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch {
      // storage unavailable: stay expanded
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, prev ? "0" : "1");
      } catch {
        // ignore
      }
      return !prev;
    });
  };

  const footerItems = isAdmin ? [...FOOTER_ITEMS, ADMIN_NAV_ITEM] : FOOTER_ITEMS;

  // Sidebar body — shared by the desktop aside and the mobile drawer.
  const renderSidebar = (rail: boolean) => (
    <>
      <div className={cn("px-3 pt-1", rail && "px-2")}>
        <AccountCard user={user} profile={profile} collapsed={rail} />
      </div>

      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 pb-3 pt-2">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="mt-5 first:mt-3">
            {rail ? (
              <div className="mx-auto mb-2 h-px w-6 bg-border" aria-hidden />
            ) : (
              <p className="mb-1.5 px-2.5 text-xs font-medium text-muted-foreground/80">
                {group.label}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => (
                <NavLink
                  key={item.href}
                  item={item}
                  active={isActive(item.href)}
                  collapsed={rail}
                />
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="space-y-0.5 px-3 pb-4 pt-2">
        {isFree && (
          <NavLink
            item={{ label: "Upgrade", href: "/dashboard/upgrade", icon: Crown }}
            active={isActive("/dashboard/upgrade")}
            collapsed={rail}
            badge={
              <span className="rounded-md bg-primary/15 px-1.5 py-px text-[11px] font-medium text-primary">
                Pro
              </span>
            }
          />
        )}
        {footerItems.map((item) => (
          <NavLink key={item.href} item={item} active={isActive(item.href)} collapsed={rail} />
        ))}
        {!rail && (
          <div className="flex gap-3 px-2.5 pt-3 text-[11px] text-muted-foreground">
            <Link href="/pricing" className="hover:text-foreground">Pricing</Link>
            <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
            <Link href="/terms" className="hover:text-foreground">Terms</Link>
          </div>
        )}
      </div>
    </>
  );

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
      {/* Sidebar (desktop) */}
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 flex-col border-r bg-card transition-[width] duration-200 ease-out md:flex",
          collapsed ? "w-[68px]" : "w-60"
        )}
      >
        <div
          className={cn(
            "flex h-16 items-center",
            collapsed ? "justify-center" : "justify-between pl-5 pr-3"
          )}
        >
          {!collapsed && <Logo href="/dashboard" />}
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            className="rounded-lg border p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <PanelLeftClose className="h-4 w-4" strokeWidth={1.75} />
            )}
          </button>
        </div>
        {renderSidebar(collapsed)}
      </aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {drawerOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm md:hidden"
            onClick={() => setDrawerOpen(false)}
            aria-hidden
          >
            <motion.aside
              initial={{ x: -300 }}
              animate={{ x: 0 }}
              exit={{ x: -300 }}
              transition={{ type: "spring", damping: 28, stiffness: 320 }}
              className="flex h-full w-72 flex-col border-r bg-card shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex h-16 items-center justify-between px-5">
                <Logo href="/dashboard" />
                <button
                  type="button"
                  aria-label="Close menu"
                  className="rounded-md p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
                  onClick={() => setDrawerOpen(false)}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              {renderSidebar(false)}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-16 items-center justify-between gap-2 border-b bg-background/80 px-4 backdrop-blur-lg md:px-6">
          <div className="flex items-center gap-2">
            {/* Hamburger opens the sidebar drawer on mobile */}
            <button
              type="button"
              aria-label="Open menu"
              className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:hidden"
              onClick={() => setDrawerOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </button>
            <Logo href="/dashboard" className="md:hidden" />
          </div>
          <div className="flex items-center gap-2">
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="px-2 font-medium text-foreground sm:px-3"
              title="Your remaining credits"
            >
              <Link href="/dashboard/billing">
                <Zap className="h-4 w-4 text-primary-500" />
                <span className="tabular-nums">
                  {profile.loading ? <Pending /> : profile.creditsRemaining}
                </span>
              </Link>
            </Button>
            <Button asChild size="sm" className="hidden px-3 sm:inline-flex">
              <Link href="/dashboard/billing/credits">
                <PlusCircle className="h-4 w-4" /> Credit packs
              </Link>
            </Button>
            <NotificationsBell />
            <ThemeToggle />
            <div className="md:hidden">
              <UserMenu user={user} />
            </div>
          </div>
        </header>
        <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
