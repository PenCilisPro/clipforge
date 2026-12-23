import http from "node:http";
import fs from "node:fs";
const video = fs.readFileSync(new URL("./clip.mp4", import.meta.url));
const base = "http://127.0.0.1:4000";
const now = Date.now(), iso = (d) => new Date(now + d).toISOString();
const clip = (id, extra = {}) => ({ id, project_id: "p1", title: `Test clip ${id}`, hook_text: "A hook", start_time: 2, end_time: 16, virality_score: 88, reason: "Strong opening", hashtags: ["test"], status: "ready", storage_path: "x", caption_style: "classic", ...extra });
const cover = { clip_id: "c1", thumbnail_url: `${base}/none.jpg`, score: 88 };
const p1 = { id: "p1", title: "Test podcast", source_type: "upload", duration_seconds: 20, status: "done", created_at: iso(-36e5), project_mode: "clips" };
const p2 = { id: "p2", title: "Still working", source_type: "url", source_url: "https://example.com/v", status: "processing", created_at: iso(-6e4), project_mode: "clips" };
const srt = "1\n00:00:00,000 --> 00:00:03,000\nHello from the test\n\n2\n00:00:03,000 --> 00:00:07,000\nSecond caption line\n";
const ok = {
  "/api/me": { profile: { id: "u", email: "t@example.com", display_name: "Test User", plan: "free", credits_remaining: 60, is_admin: false } },
  "/api/projects": { projects: [{ ...p1, cover, clips: [{ count: 2 }] }, { ...p2, clips: [{ count: 0 }] }] },
  "/api/projects/p1": { project: { ...p1, clips: [clip("c1"), clip("c2", { virality_score: 60, status: "rendering" })], jobs: [] } },
  "/api/clips/c1/playback": { video_url: `${base}/clip.mp4`, srt_url: `${base}/c1.srt`, thumbnail_url: null, is_final_render: true },
  "/api/clips/c1/source-playback": { video_url: `${base}/clip.mp4`, split: false, duration: 20 },
  "/api/schedule": { posts: [{ id: "s1", clip_id: "c1", platform: "tiktok", caption_text: "x", scheduled_time: iso(864e5), status: "scheduled" }] },
  "/api/social/connections": { connections: [] },
  "/api/feedback": { feedback: [] }, "/api/upgrade-requests": { requests: [] },
  "/api/pricing": { plans: [] }, "/api/branding": {},
};
http.createServer((q, r) => {
  const path = new URL(q.url, base).pathname;
  console.log(q.method, path);
  const json = (s, b) => { r.writeHead(s, { "content-type": "application/json" }); r.end(JSON.stringify(b)); };
  if (path === "/clip.mp4") {
    const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? "");
    const a = m ? +m[1] : 0, z = m && m[2] ? Math.min(+m[2], video.length - 1) : video.length - 1;
    r.writeHead(m ? 206 : 200, { "content-type": "video/mp4", "accept-ranges": "bytes", "content-length": z - a + 1, ...(m && { "content-range": `bytes ${a}-${z}/${video.length}` }) });
    return r.end(q.method === "HEAD" ? undefined : video.subarray(a, z + 1));
  }
  if (path === "/c1.srt") { r.writeHead(200); return r.end(srt); }
  if (path.startsWith("/quota/")) return json(503, { error: "ClipForge is over its database limit right now. Please try again in a few minutes.", code: "quota_exhausted" });
  const hit = ok[path.replace(/^\/ok/, "")];
  return hit ? json(200, hit) : json(404, { error: "Not found" });
}).listen(4000, "127.0.0.1");
