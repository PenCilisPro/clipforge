import { Router } from "express";
import { supabaseAdmin } from "../lib/supabase.js";
import { forgetUser, requireAuth } from "../middleware/auth.js";
import { ensureMonthlyCredits } from "../lib/credits.js";
import { env } from "../config/env.js";
import { getAuth } from "firebase-admin/auth";
import { z } from "zod";
import { deleteProjectCompletely } from "./projects.js";
import { cached } from "../lib/responseCache.js";

const ME_TTL_MS = 15_000;

const router = Router();

router.get("/api/me", requireAuth, async (req, res, next) => {
  try {
    const userId = req.user.id;
    // Loaded by the layout, the dashboard and settings at the same moment.
    const body = await cached(userId, req.user.unconfirmedAdmin ? "me:unconfirmed" : "me", ME_TTL_MS, async () => {
      // Refill credits to the plan's monthly allotment when the window elapsed.
      await ensureMonthlyCredits(userId);
      const { data, error } = await supabaseAdmin
        .from("profiles")
        .select("id, email, display_name, avatar_url, plan, credits_remaining, created_at")
        .eq("id", userId)
        .single();
      if (error) throw error;
      // From the verified sign-in, not from the stored profile.
      const isAdmin = env.adminEmails.includes(req.user.email);
      // Admins are always on Pro, even if the profile sync hasn't landed yet.
      const profile = isAdmin && data.plan !== "pro" ? { ...data, plan: "pro" } : data;
      return {
        profile: { ...profile, is_admin: isAdmin, confirm_email_for_admin: req.user.unconfirmedAdmin },
      };
    });
    res.json(body);
  } catch (err) {
    next(err);
  }
});

const profileSchema = z.object({
  display_name: z.string().trim().max(100).nullish().transform((v) => v || null),
  // Rendered as an image by the clients: only well-formed https URLs.
  avatar_url: z
    .string()
    .trim()
    .max(1000)
    .nullish()
    .transform((v) => v || null)
    .refine((v) => v == null || /^https:\/\/[^\s]+$/i.test(v), "Avatar URL must be a valid https:// link"),
});

/** Update the editable profile fields (the mobile app; the web writes directly). */
router.patch("/api/me", requireAuth, async (req, res, next) => {
  try {
    const body = profileSchema.parse(req.body ?? {});
    const updates = {};
    if ("display_name" in (req.body ?? {})) updates.display_name = body.display_name;
    if ("avatar_url" in (req.body ?? {})) updates.avatar_url = body.avatar_url;
    if (Object.keys(updates).length === 0) return res.status(400).json({ error: "Nothing to update" });
    const { error } = await supabaseAdmin.from("profiles").update(updates).eq("id", req.user.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.issues[0]?.message ?? "Invalid profile" });
    }
    next(err);
  }
});

// Keep in step with frontend/lib/onboarding.ts. Unknown values are dropped
// rather than rejected, so a stale client never blocks someone's signup.
const ONBOARDING_VALUES = {
  role: ["podcaster", "youtuber", "streamer", "agency", "educator", "brand", "other"],
  platforms: ["tiktok", "shorts", "instagram", "facebook"],
  goal: ["grow", "time", "backlog", "clients"],
  source: ["search", "tiktok", "youtube", "x", "friend", "ai", "other"],
};
const pick = (list) => z.string().nullish().transform((v) => (v && list.includes(v) ? v : null));

const onboardingSchema = z.object({
  status: z.enum(["complete", "skipped"]),
  display_name: z.string().trim().max(60).nullish().transform((v) => v || null),
  role: pick(ONBOARDING_VALUES.role),
  goal: pick(ONBOARDING_VALUES.goal),
  source: pick(ONBOARDING_VALUES.source),
  platforms: z
    .array(z.string())
    .max(10)
    .nullish()
    .transform((v) => [...new Set((v ?? []).filter((p) => ONBOARDING_VALUES.platforms.includes(p)))]),
});

/** Save the post-signup welcome answers (web /welcome flow). */
router.post("/api/me/onboarding", requireAuth, async (req, res, next) => {
  try {
    const body = onboardingSchema.parse(req.body ?? {});
    const updates = {
      onboarding_status: body.status,
      onboarding: {
        role: body.role,
        platforms: body.platforms,
        goal: body.goal,
        source: body.source,
        finished_at: new Date().toISOString(),
        version: 1,
      },
    };
    if (body.display_name) updates.display_name = body.display_name;
    const { error } = await supabaseAdmin.from("profiles").update(updates).eq("id", req.user.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.issues[0]?.message ?? "Invalid answers" });
    }
    next(err);
  }
});

const deleteSchema = z.object({ confirm: z.literal("DELETE") });

/**
 * Delete the signed-in account and its data: every project (with clips,
 * jobs, scheduled posts and stored files), connected social accounts and
 * their tokens, feedback, upgrade requests, the profile, and finally the
 * Firebase sign-in itself. Requires { confirm: "DELETE" } in the body.
 */
router.delete("/api/me", requireAuth, async (req, res, next) => {
  try {
    deleteSchema.parse(req.body ?? {});
    const userId = req.user.id;

    const { data: projects, error: listError } = await supabaseAdmin
      .from("projects")
      .select("id")
      .eq("user_id", userId);
    if (listError) throw listError;
    for (const p of projects ?? []) await deleteProjectCompletely(p.id, userId);

    for (const table of ["scheduled_posts", "social_connections", "feedback", "upgrade_requests", "push_devices"]) {
      const { error } = await supabaseAdmin.from(table).delete().eq("user_id", userId);
      if (error) throw error;
    }
    const { error: profileError } = await supabaseAdmin.from("profiles").delete().eq("id", userId);
    if (profileError) throw profileError;

    await getAuth()
      .deleteUser(userId)
      .catch((e) => {
        if (e?.code !== "auth/user-not-found") throw e;
      });
    // Its still-unexpired token must not ride the auth cache afterwards.
    forgetUser(userId);
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Type DELETE to confirm' });
    }
    next(err);
  }
});

export default router;
