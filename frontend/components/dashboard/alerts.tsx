"use client";

import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { toast } from "sonner";

import { useDashboardSession } from "@/components/dashboard/session-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { alertsState, sendTestAlert, turnOffAlerts, turnOnAlerts, type AlertsState } from "@/lib/alerts";

function useAlerts() {
  const { user } = useDashboardSession();
  const [state, setState] = useState<AlertsState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    alertsState(user.id)
      .catch(() => "unsupported" as const)
      .then((s) => !cancelled && setState(s));
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const test = () =>
    run(async () => {
      await sendTestAlert();
      toast.success("Test sent. It should show up in a few seconds.");
    });
  const turnOn = () =>
    run(async () => {
      const next = await turnOnAlerts(user.id);
      setState(next);
      // The first alert proves to the user that they arrive on this device.
      if (next === "on") await sendTestAlert();
    });
  const turnOff = () =>
    run(async () => {
      await turnOffAlerts();
      setState("off");
    });

  return { state, busy, turnOn, turnOff, test };
}

const HELP: Partial<Record<AlertsState, string>> = {
  "needs-home-screen":
    "On iPhone and iPad, alerts only work from the Home Screen. In Safari, tap Share, then Add to Home Screen. Open ClipForge from there, sign in, and turn alerts on in Settings.",
  blocked:
    "Notifications for ClipForge are blocked. Allow them in your browser's or phone's settings, then reload this page.",
  unsupported: "This browser can't show alerts. Update it, or open ClipForge in another one.",
};

/** Settings: the switch for this device. */
export function AlertsCard() {
  const { state, busy, turnOn, turnOff, test } = useAlerts();
  const help = state && HELP[state];
  return (
    <Card id="alerts">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <BellRing className="h-4 w-4 text-primary-500" /> Alerts
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-1">
            <Label htmlFor="alerts-switch">Alerts on this device</Label>
            <p className="text-xs text-muted-foreground">
              When your clips are ready or a video fails, even with ClipForge closed. Signing out
              turns them off.
            </p>
          </div>
          <Switch
            id="alerts-switch"
            checked={state === "on"}
            disabled={busy || (state !== "on" && state !== "off")}
            onCheckedChange={(on) => (on ? turnOn() : turnOff())}
          />
        </div>
        {help && <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">{help}</p>}
        {state === "on" && (
          <Button variant="outline" size="sm" onClick={test} disabled={busy}>
            Send a test alert
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

/** On a project that is still being made: offer to say when it is done. */
export function AlertsPrompt() {
  const { state, busy, turnOn } = useAlerts();
  if (!state || state === "unsupported" || state === "blocked") return null;
  return (
    <div className="mt-4 flex flex-col gap-3 rounded-xl border bg-card p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
      <p className="text-muted-foreground">
        {state === "on"
          ? "You'll get an alert when this is done, so you can close this page."
          : state === "off"
            ? "You don't have to wait here. Get an alert when this is done."
            : HELP[state]}
      </p>
      {state === "off" && (
        <Button size="sm" className="shrink-0" onClick={turnOn} disabled={busy}>
          <BellRing className="h-4 w-4" /> Alert me
        </Button>
      )}
    </div>
  );
}
