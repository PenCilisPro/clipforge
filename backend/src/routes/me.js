import { Router } from "express";
import { supabaseAdmin } from "../lib/supabase.js";
import { requireAuth } from "../middleware/auth.js";
import { ensureMonthlyCredits } from "../lib/credits.js";
import { env } from "../config/env.js";
import { getAuth } from "firebase-admin/auth";
import { z } from "zod";
import { deleteProjectCompletely } from "./projects.js";

const router = Router();

router.get("/api/me", requireAuth, async (req, res, next) => {
  try {
    // Refill credits to the plan's monthly allotment when the window elapsed.
    await ensureMonthlyCredits(req.user.id);
    const { data, error } = await supabaseAdmin
      .from("profiles")
      .select("id, email, display_name, avatar_url, plan, credits_remaining, created_at")
      .eq("id", req.user.id)
      .single();
    if (error) throw error;
    const isAdmin = env.adminEmails.includes((data.email ?? "").toLowerCase());
    // Admins are always on Pro, even if the profile sync hasn't landed yet.
    const profile = isAdmin && data.plan !== "pro" ? { ...data, plan: "pro" } : data;
    res.json({ profile: { ...profile, is_admin: isAdmin } });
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

    for (const table of ["scheduled_posts", "social_connections", "feedback", "upgrade_requests"]) {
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
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Type DELETE to confirm' });
    }
    next(err);
  }
});

export default router;
