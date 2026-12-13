"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { ArrowRight } from "lucide-react";

import { FadeIn, SectionHeading } from "@/components/landing/fade-in";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Plan limits mirror DEFAULT_TIERS in pricing.tsx (upload minutes per month
 * and max clips per video). If an admin changes live pricing, update both.
 */
const PLANS = [
  { name: "Free", minutes: 60, clipsPerVideo: 3, price: 0 },
  { name: "Pro", minutes: 600, clipsPerVideo: 10, price: 29 },
  { name: "Business", minutes: 3000, clipsPerVideo: 10, price: 99 },
] as const;

function Slider({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (v: number) => void;
}) {
  const id = useId();
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={id} className="text-sm text-muted-foreground">
          {label}
        </label>
        <span className="font-mono text-sm tabular-nums">
          {value} {unit}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-3 w-full accent-[hsl(var(--primary))]"
      />
    </div>
  );
}

export function ClipCalculator() {
  const [episodes, setEpisodes] = useState(4);
  const [length, setLength] = useState(60);
  const [handMinutes, setHandMinutes] = useState(30);

  const minutes = episodes * length;
  const plan = PLANS.find((p) => p.minutes >= minutes);
  const capped = plan ?? PLANS[PLANS.length - 1];
  const clips = episodes * capped.clipsPerVideo;
  const hoursByHand = (clips * handMinutes) / 60;

  return (
    <section id="calculator" className="scroll-mt-16 border-t py-24 md:py-32">
      <div className="container">
        <SectionHeading
          center
          title="What a month of episodes turns into"
          description="Set how much you record. We'll show the plan that covers it and the editing time it replaces."
        />

        <FadeIn delay={0.05} className="mx-auto mt-14 max-w-5xl">
          <div className="grid overflow-hidden rounded-3xl border bg-card lg:grid-cols-[1fr_1.1fr]">
            <div className="space-y-8 p-6 md:p-8">
              <Slider
                label="Episodes per month"
                value={episodes}
                min={1}
                max={30}
                step={1}
                unit={episodes === 1 ? "episode" : "episodes"}
                onChange={setEpisodes}
              />
              <Slider
                label="Average episode length"
                value={length}
                min={10}
                max={180}
                step={5}
                unit="min"
                onChange={setLength}
              />
              <Slider
                label="Your time to cut one clip by hand"
                value={handMinutes}
                min={10}
                max={90}
                step={5}
                unit="min"
                onChange={setHandMinutes}
              />
              <p className="text-xs leading-5 text-muted-foreground">
                1 credit = 1 minute of uploaded video. Clip counts are the plan&apos;s
                maximum per video; ClipForge may return fewer if an episode has
                fewer strong moments.
              </p>
            </div>

            <div className="flex flex-col border-t bg-background/40 p-6 md:p-8 lg:border-l lg:border-t-0">
              <dl className="grid grid-cols-2 gap-x-6 gap-y-8">
                <div>
                  <dt className="text-sm text-muted-foreground">Upload minutes</dt>
                  <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight">
                    {minutes.toLocaleString()}
                  </dd>
                </div>
                <div>
                  <dt className="text-sm text-muted-foreground">Clips (max)</dt>
                  <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight">
                    {clips.toLocaleString()}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-sm text-muted-foreground">Hand-editing saved</dt>
                  <dd className="mt-1 text-5xl font-semibold tabular-nums tracking-tight text-primary">
                    {hoursByHand < 10 ? hoursByHand.toFixed(1) : Math.round(hoursByHand)} h
                  </dd>
                </div>
              </dl>

              <div className="mt-8 border-t pt-6">
                {plan ? (
                  <p className="text-sm">
                    <span className="font-semibold">{plan.name}</span>
                    <span className="text-muted-foreground">
                      {" "}
                      covers this ({plan.minutes.toLocaleString()} min / month
                      {plan.price ? `, $${plan.price}/mo` : ", free"}).
                    </span>
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    That&apos;s more than Business includes (3,000 min / month).
                  </p>
                )}
                <div className="mt-3 flex gap-1.5" aria-hidden>
                  {PLANS.map((p) => (
                    <span
                      key={p.name}
                      className={cn(
                        "h-1.5 flex-1 rounded-full transition-colors",
                        plan && PLANS.indexOf(p) <= PLANS.indexOf(plan)
                          ? "bg-primary"
                          : "bg-muted"
                      )}
                    />
                  ))}
                </div>
                <Button asChild className="mt-6 w-full sm:w-auto">
                  <Link href={plan && plan.price === 0 ? "/signup" : "#pricing"}>
                    {plan && plan.price === 0 ? "Start free" : "Compare plans"}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        </FadeIn>
      </div>
    </section>
  );
}
