const TIKTOK_API = "https://open.tiktokapis.com/v2";

const POLL_MS = Number(process.env.TIKTOK_POLL_MS) || 5000;

const DEFAULT_PRIVACY = process.env.TIKTOK_PRIVACY_LEVEL ?? "PUBLIC_TO_EVERYONE";

/**
 * TikTok Content Posting API — direct post with PULL_FROM_URL:
 *   1. POST /post/publish/video/init/ (TikTok fetches the clip from video_url)
 *   2. Poll /post/publish/status/fetch/ until PUBLISH_COMPLETE.
 */
export async function publishToTikTok({ accessToken, caption, videoUrl }) {
  const title = caption.split("\n").map((l) => l.trim()).filter(Boolean).join(" ").slice(0, 2200);

  const initRes = await fetch(`${TIKTOK_API}/post/publish/video/init/`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      post_info: {
        title,
        privacy_level: DEFAULT_PRIVACY,
        disable_comment: false,
        disable_duet: false,
        disable_stitch: false,
      },
      source_info: { source: "PULL_FROM_URL", video_url: videoUrl },
    }),
  });
  if (!initRes.ok) {
    throw new Error(`TikTok init failed (${initRes.status}): ${await initRes.text()}`);
  }
  const initData = await initRes.json();
  const publishId = initData?.data?.publish_id;
  if (!publishId) throw new Error(`TikTok init error: ${initData?.error?.message ?? "no publish_id"}`);

  // data.status is a plain string and the failure text is data.fail_reason:
  // https://developers.tiktok.com/doc/content-posting-api-reference-get-video-status
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    const statusRes = await fetch(`${TIKTOK_API}/post/publish/status/fetch/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ publish_id: publishId }),
    });
    if (statusRes.status === 401 || statusRes.status === 403) {
      // Asking again won't help, and the video may well be up already.
      throw new Error(
        `TikTok accepted the video but then refused to say whether it posted (HTTP ${statusRes.status}). Check your TikTok profile before posting it again.`
      );
    }
    const body = await statusRes.text();
    let data;
    try {
      data = JSON.parse(body)?.data;
    } catch {
      continue; // a gateway error page, not an answer
    }
    if (data?.status === "PUBLISH_COMPLETE") {
      // Post ids are too long for a JS number, so take the digits as text. The
      // list stays empty until TikTok's moderation has passed the post.
      const postId = /"publicaly_available_post_id"\s*:\s*\[\s*"?(\d+)/.exec(body)?.[1];
      return {
        externalId: postId ?? publishId,
        externalUrl: postId ? `https://www.tiktok.com/@me/video/${postId}` : null,
      };
    }
    if (data?.status === "FAILED") {
      throw new Error(`TikTok publish failed: ${data.fail_reason || "no reason given"}`);
    }
  }
  throw new Error("TikTok didn't confirm the post within 5 minutes. Check your TikTok profile before posting it again.");
}
