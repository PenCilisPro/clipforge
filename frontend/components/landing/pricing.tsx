"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";

import { API_URL } from "@/lib/api";
import { FadeIn, SectionHeading } from "@/components/landing/fade-in";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * Built-in fallback — shown until (and if) the backend responds, so the
 * landing page still renders if /api/pricing is unreachable. Admins edit the
 * live values from the admin page; edits persist in the pricing_plans table.
 */
const DEFAULT_TIERS = [
  {
    name: "Free",
    monthly: 0,
    annual: 0,
    tagline: "For trying things out",
    credits: "60 upload minutes / month",
    features: [
      "Up to 5 clips per video",
      "Every caption style",
      "Download clips as MP4",
      "One connected social account",
      "Community support",
    ],
    cta: "Start Free",
    highlighted: false,
    icon: "sparkles",
  },
  {
    name: "Pro",
    monthly: 29,
    annual: 23,
    tagline: "For serious creators",
    credits: "600 upload minutes / month",
    features: [
      "Up to 15 clips per video",
      "Every caption style",
      "Scheduled posting",
      "Several connected social accounts",
      "Email support",
    ],
    cta: "Get Pro",
    highlighted: true,
    icon: "zap",
  },
  {
    name: "Business",
    monthly: 99,
    annual: 79,
    tagline: "For teams and agencies",
    credits: "3,000 upload minutes / month",
    features: [
      "Everything in Pro",
      "5 times the minutes of Pro",
      "Dedicated support",
    ],
    cta: "Get Business",
    highlighted: false,
    icon: "crown",
  },
];

type Tier = (typeof DEFAULT_TIERS)[number];

/** Lines the live plans may still carry from the first seed, as they are now. */
const UPDATED: Record<string, string> = {
  "Up to 3 clips per video": "Up to 5 clips per video",
  "Up to 10 clips per video": "Up to 15 clips per video",
  "Multi-platform scheduling": "Scheduled posting",
  "Social publishing for all platforms": "Several connected social accounts",
};

/**
 * Lines from the original plan seed that the product doesn't do. The live
 * plans in the database may still list them, so they are left out here. Take a
 * line off this list when the feature ships.
 */
const NOT_BUILT = new Set([
  "5 team seats",
  "API access + webhooks",
  "Custom brand kit presets",
  "Priority cloud rendering",
  "3 caption style presets",
  "ClipForge watermark on clips",
  "All caption styles + logo watermark",
  "No watermark on exports",
]);

interface PlanRow {
  name: string;
  tagline: string;
  monthly_price: number | string;
  annual_price: number | string;
  credits_label: string;
  features: string[] | null;
  cta_label: string;
  highlighted: boolean;
  icon: string;
}

function toTier(plan: PlanRow): Tier {
  return {
    name: plan.name,
    monthly: Number(plan.monthly_price),
    annual: Number(plan.annual_price),
    tagline: plan.tagline,
    credits: plan.credits_label,
    features: (plan.features ?? []).map((f) => UPDATED[f.trim()] ?? f).filter((f) => !NOT_BUILT.has(f.trim())),
    cta: plan.cta_label,
    highlighted: plan.highlighted,
    icon: plan.icon ?? "sparkles",
  };
}

export function Pricing() {
  const [annual, setAnnual] = useState(true);
  const [tiers, setTiers] = useState<Tier[]>(DEFAULT_TIERS);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_URL}/api/pricing`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        const plans: PlanRow[] = data?.plans ?? [];
        if (!cancelled && plans.length > 0) setTiers(plans.map(toTier));
      } catch {
        // keep the built-in defaults
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section id="pricing" className="scroll-mt-16 border-t py-24 md:py-32">
      <div className="container">
        <div className="flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
          <SectionHeading
            title="Pricing by the minute of video"
            description="Start free. Upgrade when you're posting every week."
          />
          <FadeIn className="flex items-center gap-3 text-sm">
            <Label
              htmlFor="billing-toggle"
              className={cn(
                "font-normal transition-colors",
                annual ? "text-muted-foreground" : "text-foreground"
              )}
            >
              Monthly
            </Label>
            <Switch
              id="billing-toggle"
              checked={annual}
              onCheckedChange={setAnnual}
            />
            <Label
              htmlFor="billing-toggle"
              className={cn(
                "font-normal transition-colors",
                annual ? "text-foreground" : "text-muted-foreground"
              )}
            >
              Annual <span className="text-muted-foreground">· save 20%</span>
            </Label>
          </FadeIn>
        </div>

        <div className="mt-16 grid gap-4 lg:grid-cols-3">
          {tiers.map((tier, i) => (
            <FadeIn key={tier.name} delay={i * 0.05}>
              <Card
                className={cn(
                  "flex h-full flex-col rounded-2xl",
                  tier.highlighted && "border-primary ring-1 ring-primary"
                )}
              >
                <CardHeader className="space-y-0 p-6 pb-6 md:p-8 md:pb-6">
                  <div className="flex items-baseline justify-between gap-4">
                    <h3 className="text-lg font-semibold">{tier.name}</h3>
                    {tier.highlighted && (
                      <span className="rounded-full bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground">
                        Most popular
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {tier.tagline}
                  </p>
                  <div className="mt-8 flex items-baseline gap-2">
                    <span className="text-[44px] font-bold leading-none tracking-[-0.02em] tabular-nums">
                      ${annual ? tier.annual : tier.monthly}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      / month{annual && tier.monthly > 0 ? ", billed yearly" : ""}
                    </span>
                  </div>
                  <p className="mt-4 font-mono text-xs text-primary">
                    {tier.credits}
                  </p>
                </CardHeader>
                <CardContent className="flex-1 border-t px-6 pb-6 pt-6 md:px-8">
                  <ul className="space-y-3 text-sm">
                    {tier.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-3">
                        <Check
                          className={cn(
                            "mt-0.5 h-4 w-4 shrink-0",
                            "text-primary"
                          )}
                          strokeWidth={1.5}
                        />
                        <span className="text-foreground/80">{feature}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
                <CardFooter className="p-6 pt-0 md:px-8 md:pb-8">
                  <Button
                    asChild
                    className="w-full"
                    variant={tier.highlighted ? "default" : "outline"}
                    size="lg"
                  >
                    <Link href="/signup">{tier.cta}</Link>
                  </Button>
                </CardFooter>
              </Card>
            </FadeIn>
          ))}
        </div>
      </div>
    </section>
  );
}
