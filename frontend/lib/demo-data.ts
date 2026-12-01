/**
 * Demo-mode fixtures and handlers (see lib/demo.ts). Loaded with a dynamic
 * import only when demo mode is on, so production bundles never fetch it.
 */
import type { Clip, Job, Platform, Project, ScheduledPost, SocialConnection } from "@/lib/types";
import { stock, type StockKey } from "@/lib/stock";
import { demoUser } from "@/lib/demo";

const UID = demoUser.uid;
const now = Date.now();
const ago = (h: number) => new Date(now - h * 3_600_000).toISOString();
const ahead = (h: number) => new Date(now + h * 3_600_000).toISOString();

const profile = {
  id: UID,
  email: demoUser.email,
  display_name: "Demo Clipper",
  avatar_url: null,
  plan: "pro",
  credits_remaining: 412,
  theme_preference: "dark",
  created_at: ago(24 * 40),
};

type ClipSeed = [title: string, hook: string, start: number, len: number, score: number, img: StockKey, status?: Clip["status"]];

function makeClips(projectId: string, seeds: ClipSeed[]): Clip[] {
  return seeds.map(([title, hook, start, len, score, img, status = "ready"], i) => ({
    id: `${projectId}-c${i + 1}`,
    project_id: projectId,
    user_id: UID,
    title,
    hook_text: hook,
    start_time: start,
    end_time: start + len,
    virality_score: score,
    reason: "Opens on a strong claim and pays it off inside 30 seconds.",
    hashtags: ["podcast", "startups"],
    caption_style: "karaoke",
    caption_stroke: false,
    caption_shadow: true,
    caption_stroke_color: "#000000",
    caption_stroke_size: 0,
    caption_shadow_color: "#000000",
    caption_shadow_size: 4,
    caption_color: "#ffffff",
    caption_font: "anton",
    video_fit: "cover",
    video_background_blur: false,
    srt_override: null,
    broll_json: null,
    raw_clip_path: null,
    srt_path: null,
    storage_path: status === "ready" ? `demo/${projectId}/${i}.mp4` : null,
    thumbnail_path: stock(img, 360, 640),
    render_id: null,
    render_provider: null,
    shotstack_render_id: null,
    status,
    error_message: status === "failed" ? "Render timed out" : null,
    created_at: ago(2),
  }));
}

function project(
  id: string,
  title: string,
  hoursAgo: number,
  duration: number,
  status: Project["status"],
  sourceUrl: string,
  seeds: ClipSeed[],
): Project & { clips: Clip[] } {
  const clips = makeClips(id, seeds);
  const best = [...clips].sort((a, b) => (b.virality_score ?? 0) - (a.virality_score ?? 0))[0];
  return {
    id,
    user_id: UID,
    title,
    source_url: sourceUrl,
    source_type: "url",
    original_video_path: null,
    duration_seconds: duration,
    transcript_json: null,
    status,
    error_message: status === "failed" ? "Source video is private" : null,
    created_at: ago(hoursAgo),
    project_mode: "clips",
    cover: best ? { clip_id: best.id, thumbnail_url: best.thumbnail_path!, score: best.virality_score } : null,
    clips,
  };
}

const PROJECTS = [
  project("p1", "Episode 112 · Hiring your first ten people", 3, 6147, "done", "https://youtube.com/watch?v=demo112", [
    ["The hire I'd undo first", "I hired for speed and it cost us a year", 872, 34, 92, "studioGuest"],
    ["Why our first 100 videos flopped", "Nobody watched them. Here's why.", 1878, 42, 87, "laugh"],
    ["The $10M pricing mistake", "We charged too little for two years", 2885, 31, 81, "duo"],
    ["Interview question that never fails", "Ask this and watch them think", 3410, 28, 74, "standing"],
    ["Firing a friend", "The hardest call I made as a founder", 4022, 47, 69, "headphones"],
    ["Remote vs office, settled", "We tried both. Data says this.", 4630, 39, 58, "studioWide", "rendering"],
    ["Cold email that got a reply", "Three lines. That's it.", 5120, 25, 52, "studioGuest", "failed"],
  ]),
  project("p2", "Twitch VOD · 6h ranked grind", 26, 21600, "done", "https://twitch.tv/videos/demo", [
    ["1v4 clutch on match point", "Nobody thought this was possible", 4102, 22, 95, "streamer"],
    ["Chat called it before I did", "Chat was right. Again.", 9010, 31, 77, "streamer"],
    ["Rage quit, then comeback", "Down 0-11. Watch this.", 15020, 44, 71, "streamer"],
  ]),
  project("p3", "Webinar · Pricing pages that convert", 50, 3320, "processing", "https://zoom.us/rec/demo", []),
  project("p4", "Lecture 7 · Supply and demand", 98, 4210, "done", "https://youtube.com/watch?v=demo7", [
    ["Why prices never fall back", "Sticky prices, explained in 30s", 640, 33, 84, "educator"],
    ["The coffee shop example", "Your latte explains inflation", 1520, 29, 66, "educator"],
  ]),
  project("p5", "Private stream link", 140, 0, "failed", "https://youtube.com/watch?v=private", []),
];

const JOBS: Job[] = [
  { id: "j1", project_id: "p3", clip_id: null, job_type: "download", status: "completed", error_message: null, created_at: ago(1), updated_at: ago(1) },
  { id: "j2", project_id: "p3", clip_id: null, job_type: "transcribe", status: "completed", error_message: null, created_at: ago(1), updated_at: ago(0.5) },
  { id: "j3", project_id: "p3", clip_id: null, job_type: "analyze", status: "active", error_message: null, created_at: ago(0.5), updated_at: ago(0.1) },
];

const CONNECTIONS: SocialConnection[] = [
  { id: "sc1", user_id: UID, platform: "tiktok", platform_account_id: "1", platform_username: "clipsdaily", connected_at: ago(500) },
  { id: "sc2", user_id: UID, platform: "youtube", platform_account_id: "2", platform_username: "Clips Daily", connected_at: ago(400) },
];

const POSTS: ScheduledPost[] = (
  [
    ["p1-c1", "tiktok", 20, "scheduled"],
    ["p1-c2", "youtube", 44, "scheduled"],
    ["p2-c1", "tiktok", -20, "published"],
    ["p4-c1", "youtube", -60, "published"],
  ] as [string, Platform, number, ScheduledPost["status"]][]
).map(([clipId, platform, h, status], i) => ({
  id: `sp${i + 1}`,
  user_id: UID,
  clip_id: clipId,
  platform,
  caption_text: null,
  scheduled_time_utc: h > 0 ? ahead(h) : ago(-h),
  status,
  external_post_id: null,
  error_message: null,
  created_at: ago(72),
  clips: { title: PROJECTS.flatMap((p) => p.clips).find((c) => c.id === clipId)?.title ?? null },
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TABLES: Record<string, any[]> = {
  projects: PROJECTS.map(({ clips, ...p }) => ({ ...p, clips: [{ count: clips.length }] })),
  clips: PROJECTS.flatMap((p) => p.clips),
  jobs: JOBS,
  scheduled_posts: POSTS,
  social_connections: CONNECTIONS,
  feedback: [],
  upgrade_requests: [],
};

/** Minimal supabase-js style builder over the fixture tables. */
export class DemoQuery {
  private filters: [string, unknown][] = [];
  private orderBy: { field: string; asc: boolean } | null = null;
  private n: number | null = null;
  private one = false;
  private head = false;
  private write = false;
  constructor(private table: string) {}
  select(_s?: string, opts?: { head?: boolean }) {
    if (opts?.head) this.head = true;
    return this;
  }
  eq(f: string, v: unknown) {
    this.filters.push([f, v]);
    return this;
  }
  order(field: string, o: { ascending?: boolean } = {}) {
    this.orderBy = { field, asc: o.ascending !== false };
    return this;
  }
  limit(n: number) {
    this.n = n;
    return this;
  }
  single() {
    this.one = true;
    return this;
  }
  maybeSingle() {
    return this.single();
  }
  insert() {
    this.write = true;
    return this;
  }
  update() {
    this.write = true;
    return this;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  run(): any {
    if (this.write) return { data: null, error: null };
    if (this.table === "profiles") return { data: profile, error: null };
    let rows = (TABLES[this.table] ?? []).filter((r) =>
      this.filters.every(([f, v]) => r[f] === v),
    );
    if (this.orderBy) {
      const { field, asc } = this.orderBy;
      rows = [...rows].sort((a, b) => (a[field] > b[field] ? 1 : -1) * (asc ? 1 : -1));
    }
    if (this.n != null) rows = rows.slice(0, this.n);
    if (this.head) return { data: null, error: null, count: rows.length };
    if (this.one) return { data: rows[0] ?? null, error: null };
    return { data: rows, error: null };
  }
}


/** Stub responses for apiFetch. Unknown writes succeed with an empty body. */
export async function handleDemoApi(path: string, method = "GET"): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 120));
  const p = path.split("?")[0];
  if (method !== "GET") return {};
  if (p === "/api/me") return { profile };
  if (p === "/api/projects") return { projects: PROJECTS.map(({ clips, ...rest }) => ({ ...rest, clips: [{ count: clips.length }] })) };
  let m = p.match(/^\/api\/projects\/([^/]+)$/);
  if (m) {
    const found = PROJECTS.find((x) => x.id === m![1]);
    if (!found) throw Object.assign(new Error("Not found"), { status: 404 });
    return { project: { ...found, jobs: JOBS.filter((j) => j.project_id === found.id) } };
  }
  m = p.match(/^\/api\/clips\/([^/]+)\/playback$/);
  if (m) {
    const clip = TABLES.clips.find((c: Clip) => c.id === m![1]);
    return { video_url: null, thumbnail_url: clip?.thumbnail_path ?? null, srt_url: null };
  }
  if (p === "/api/pricing") return { plans: [] };
  if (p.endsWith("/music") || p === "/api/music") return { configured: false, tracks: [] };
  if (p === "/api/analytics/platform") return { configured: false };
  return {};
}
