import { Router } from "express";
import { z } from "zod";
import { supabaseAdmin } from "../lib/supabase.js";
import { requireAuth } from "../middleware/auth.js";
import { perUser } from "../middleware/security.js";
import { deviceId, isDeviceKey, isPushEndpoint, pushPublicKey } from "../lib/pushDevices.js";
import { enqueueAlert } from "../lib/queues.js";

/**
 * Alerts when clips are ready or a video fails. Each browser that turns them
 * on is one push_devices row; the worker sends to them (worker/src/lib/alerts.js).
 */
const router = Router();
const limit = perUser(20);

const endpointSchema = z.string().max(1000).refine(isPushEndpoint, "This browser's alerts aren't supported");
const deviceSchema = z.object({
  endpoint: endpointSchema,
  keys: z.object({
    p256dh: z.string().max(100).refine(isDeviceKey, "Invalid device key"),
    auth: z.string().regex(/^[\w-]{22}={0,2}$/, "Invalid device key"),
  }),
});
const endpointOnly = z.object({ endpoint: endpointSchema });

/** Parse the body, or answer 400 and return null. */
function parse(schema, req, res) {
  const result = schema.safeParse(req.body);
  if (result.success) return result.data;
  res.status(400).json({ error: result.error.issues[0]?.message ?? "Invalid request" });
  return null;
}

router.get("/api/alerts", requireAuth, (_req, res) => {
  res.json({ public_key: pushPublicKey() });
});

/** Turn alerts on for this browser. Also moves it to whoever is signed in now. */
router.put("/api/alerts/device", requireAuth, limit, async (req, res) => {
  const body = parse(deviceSchema, req, res);
  if (!body) return;
  const { error } = await supabaseAdmin.from("push_devices").upsert(
    {
      id: deviceId(body.endpoint),
      user_id: req.user.id,
      endpoint: body.endpoint,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
    },
    { onConflict: "id" }
  );
  if (error) throw error;
  res.json({ ok: true });
});

router.delete("/api/alerts/device", requireAuth, limit, async (req, res) => {
  const body = parse(endpointOnly, req, res);
  if (!body) return;
  const { error } = await supabaseAdmin
    .from("push_devices")
    .delete()
    .eq("id", deviceId(body.endpoint))
    .eq("user_id", req.user.id);
  if (error) throw error;
  res.json({ ok: true });
});

/** Send one alert to this browser now, so the user can see that it works. */
router.post("/api/alerts/test", requireAuth, limit, async (req, res) => {
  const body = parse(endpointOnly, req, res);
  if (!body) return;
  const id = deviceId(body.endpoint);
  const { data } = await supabaseAdmin
    .from("push_devices")
    .select("id")
    .eq("id", id)
    .eq("user_id", req.user.id)
    .maybeSingle();
  if (!data) return res.status(404).json({ error: "Alerts are off in this browser" });
  await enqueueAlert("test", { deviceId: id });
  res.status(202).json({ ok: true });
});

export default router;
