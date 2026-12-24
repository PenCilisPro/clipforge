"use client";

import { useEffect, useRef, useState } from "react";
import { KeyRound, Save, UserRound } from "lucide-react";
import { toast } from "sonner";

import { createClient } from "@/lib/supabase/client";
import { Reveal } from "@/components/dashboard/reveal";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AlertsCard } from "@/components/dashboard/alerts";
import { DeleteAccountCard } from "@/components/dashboard/delete-account-card";
import { useDashboardSession } from "@/components/dashboard/session-context";

export default function SettingsPage() {
  const { user, profile, profileLoaded, patchProfile } = useDashboardSession();
  const email = user.email;
  const [displayName, setDisplayName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  // Fill the form once from the layout's profile. If the user already typed
  // while it was loading, keep what they typed.
  const filled = useRef(false);
  const touched = useRef(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  useEffect(() => {
    if (filled.current || !profileLoaded) return;
    filled.current = true;
    if (touched.current) return;
    setDisplayName((profile?.display_name as string | null) ?? "");
    setAvatarUrl((profile?.avatar_url as string | null) ?? "");
  }, [profile, profileLoaded]);

  async function saveProfile() {
    if (savingProfile) return;
    const url = avatarUrl.trim();
    if (url) {
      // Avatar renders in an <img>; only accept well-formed https URLs.
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== "https:") throw new Error("bad protocol");
      } catch {
        toast.error("Avatar URL must be a valid https:// link");
        return;
      }
    }
    setSavingProfile(true);
    try {
      const patch = {
        display_name: displayName.trim() || null,
        avatar_url: url || null,
      };
      const { error } = await createClient()
        .from("profiles")
        .update(patch)
        .eq("id", user.id);
      if (error) throw error;
      // Update the sidebar name/avatar in place; no refetch needed.
      patchProfile(patch);
      toast.success("Profile updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update profile");
    } finally {
      setSavingProfile(false);
    }
  }

  async function changePassword() {
    if (savingPassword) return;
    if (password.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }
    if (password !== confirmPassword) {
      toast.error("Passwords don't match");
      return;
    }
    setSavingPassword(true);
    try {
      const { error } = await createClient().auth.updateUser({ password });
      if (error) throw error;
      toast.success("Password updated");
      setPassword("");
      setConfirmPassword("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update password");
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <Reveal className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Account settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage your profile and sign-in details.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <UserRound className="h-4 w-4 text-primary-500" /> Profile
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Email</Label>
            <Input value={email} disabled />
            <p className="text-xs text-muted-foreground">
              Your sign-in email can't be changed.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Display name</Label>
            <Input
              value={displayName}
              placeholder={profileLoaded ? "Your name" : "Loading…"}
              onChange={(e) => {
                touched.current = true;
                setDisplayName(e.target.value);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Avatar URL (https)</Label>
            <Input
              value={avatarUrl}
              placeholder={profileLoaded ? "https://example.com/avatar.png" : "Loading…"}
              onChange={(e) => {
                touched.current = true;
                setAvatarUrl(e.target.value);
              }}
            />
          </div>
          <div className="flex justify-end">
            <Button onClick={saveProfile} disabled={savingProfile || !profileLoaded}>
              <Save className="h-4 w-4" />
              {savingProfile ? "Saving…" : "Save profile"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-4 w-4 text-primary-500" /> Change password
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">New password</Label>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Confirm password</Label>
              <Input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end">
            <Button
              variant="outline"
              onClick={changePassword}
              disabled={savingPassword || !password || !confirmPassword}
            >
              {savingPassword ? "Updating…" : "Update password"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <AlertsCard />

      <DeleteAccountCard />
    </Reveal>
  );
}
