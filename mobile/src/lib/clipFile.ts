import { File, Paths } from "expo-file-system";
import { Asset, requestPermissionsAsync } from "expo-media-library";
import * as Sharing from "expo-sharing";
import { getPlayback } from "./playback";

/** Download the rendered MP4 to the cache once; Save and Share reuse it. */
async function localClip(clipId: string): Promise<File> {
  const target = new File(Paths.cache, `clip-${clipId}.mp4`);
  if (target.exists && target.size > 0) return target;
  const { video_url } = await getPlayback(clipId);
  return File.downloadFileAsync(video_url, target, { idempotent: true });
}

/** Save to the camera roll. Asks for add-only access, not the whole library. */
export async function saveClipToPhotos(clipId: string): Promise<void> {
  const perm = await requestPermissionsAsync(true, ["video"]);
  if (!perm.granted) {
    throw new Error("Allow ClipForge to add videos in Settings › ClipForge › Photos.");
  }
  const file = await localClip(clipId);
  await Asset.create(file.uri);
}

/** The system share sheet: TikTok, Instagram, Messages, AirDrop, Files… */
export async function shareClip(clipId: string): Promise<void> {
  const file = await localClip(clipId);
  await Sharing.shareAsync(file.uri, { mimeType: "video/mp4", UTI: "public.mpeg-4" });
}
