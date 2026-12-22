import { Router } from "express";
import { z } from "zod";
import { supabaseAdmin } from "../lib/supabase.js";
import { requireAuth } from "../middleware/auth.js";
import { perUser } from "../middleware/security.js";
import { isOwnPath, uploadProblem } from "../lib/guards.js";

const router = Router();

const CATEGORIES = ["general", "bug_report", "feature_request", "billing"];

const feedbackSchema = z.object({
  message: z.string().trim().min(1, "Feedback cannot be empty").max(4000),
  category: z.enum(CATEGORIES).default("general"),
  rating: z.coerce.number().int().min(1).max(5).nullable().optional(),
  contact_email: z
    .union([z.literal(""), z.literal(null), z.string().trim().email().max(200)])
    .optional()
    .transform((v) => (v ? v : null)),
  // Screenshot uploaded by the browser straight to the user's own folder in
  // the public assets bucket — enforce ownership so paths can't be forged.
  // nullish: clients send null explicitly when no file was attached.
  screenshot_path: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((v) => v || null),
});

/** The caller's own recent feedback with admin replies (the mobile app; the
 *  web reads it through RLS). */
router.get("/api/feedback", requireAuth, async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from("feedback")
      .select("id, message, category, rating, admin_reply, admin_replied_at, created_at")
      .eq("user_id", req.user.id)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) throw error;
    res.json({ feedback: data ?? [] });
  } catch (err) {
    next(err);
  }
});

/** Submit feedback (any signed-in user). Surfaced on the admin page. */
router.post("/api/feedback", requireAuth, perUser(10, 10 * 60_000), async (req, res, next) => {
  try {
    const { message, category, rating, contact_email, screenshot_path } =
      feedbackSchema.parse(req.body);

    if (screenshot_path) {
      if (!isOwnPath(screenshot_path, req.user.id)) {
        return res.status(400).json({ error: "Invalid screenshot path" });
      }
      const problem = await uploadProblem(`assets/${screenshot_path}`, "image");
      if (problem) return res.status(400).json({ error: problem });
    }

    const { error } = await supabaseAdmin.from("feedback").insert({
      user_id: req.user.id,
      message,
      category,
      rating: rating ?? null,
      contact_email,
      screenshot_path,
    });
    if (error) throw error;

    res.status(201).json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.issues[0]?.message ?? "Invalid feedback" });
    }
    next(err);
  }
});

export default router;
