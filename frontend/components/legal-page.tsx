import Link from "next/link";
import type { ReactNode } from "react";

import { Logo } from "@/components/logo";

export const LEGAL_EMAIL = "support@clipforge.app";

/** Shared shell for Terms, Privacy and Copyright pages. */
export function LegalPage({
  title,
  updated,
  intro,
  children,
}: {
  title: string;
  updated: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b">
        <div className="container flex h-16 items-center justify-between">
          <Logo />
          <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">
            ← Back to home
          </Link>
        </div>
      </header>
      <main className="container max-w-3xl flex-1 py-12">
        <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Last updated: {updated}</p>
        {intro && <div className="mt-6 text-[15px] leading-7 text-muted-foreground">{intro}</div>}
        <nav aria-label="Legal" className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <Link href="/terms" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            Terms of Service
          </Link>
          <Link href="/privacy" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            Privacy Policy
          </Link>
          <Link href="/copyright" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            Copyright Policy
          </Link>
        </nav>
        <div className="mt-10 space-y-8 text-[15px] leading-7 text-muted-foreground">{children}</div>
      </main>
    </div>
  );
}

export function LegalSection({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      <div className="mt-2 space-y-3">{children}</div>
    </section>
  );
}

export function MailLink({ subject }: { subject?: string }) {
  const href = `mailto:${LEGAL_EMAIL}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`;
  return (
    <a className="font-medium text-foreground underline underline-offset-4" href={href}>
      {LEGAL_EMAIL}
    </a>
  );
}

export function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      className="font-medium text-foreground underline underline-offset-4"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  );
}
