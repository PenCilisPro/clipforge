"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { FadeIn } from "@/components/landing/fade-in";
import { Button } from "@/components/ui/button";

export function FinalCta() {
  return (
    <section className="border-t py-24 md:py-32">
      <div className="container">
        <FadeIn>
          <div className="flex flex-col gap-8 rounded-2xl border bg-card p-8 md:flex-row md:items-end md:justify-between md:p-12">
            <div>
              <h2 className="max-w-xl text-[32px] font-semibold leading-[1.08] tracking-[-0.03em] md:text-[44px]">
                Start with your last episode
              </h2>
              <p className="mt-4 font-mono text-xs text-muted-foreground">
                60 free minutes every month · no credit card
              </p>
            </div>
            <Button size="xl" asChild className="self-start md:self-auto">
              <Link href="/signup">
                Start free
                <ArrowRight />
              </Link>
            </Button>
          </div>
        </FadeIn>
      </div>
    </section>
  );
}
