import { objectInfo, remove } from "./r2.js";

/** Checks on addresses and files that come from users. */

/** A Jamendo link: https and jamendo.com itself or a subdomain of it. */
export function isJamendoUrl(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && /(^|\.)jamendo\.com$/.test(url.hostname);
  } catch {
    return false;
  }
}

/**
 * A public web address. Refuses other schemes, embedded logins, bare IP
 * addresses and internal names, so a "video link" can't point the downloader
 * at a private network.
 */
export function isPublicWebUrl(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    if (url.username || url.password) return false;
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    // URL() has already turned 0x7f.1 and 2130706433 into dotted form.
    if (host.startsWith("[") || /^[\d.]+$/.test(host) || !host.includes(".")) return false;
    return !/\.(localhost|local|internal|intranet|lan|home|corp|arpa)$/.test(host);
  } catch {
    return false;
  }
}

/** True for a plain path inside the user's own folder. */
export function isOwnPath(path, userId, folder = "") {
  return (
    typeof path === "string" &&
    path.startsWith(`${userId}/${folder}`) &&
    !/[\\\u0000-\u001f\u007f]/.test(path) &&
    path.split("/").every((part) => part && part !== "." && part !== "..")
  );
}

const MB = 1024 * 1024;
export const UPLOAD_LIMITS = {
  image: { maxBytes: 20 * MB, types: /^image\/(png|jpeg|webp|gif)$/, label: "an image up to 20 MB" },
  attachment: {
    maxBytes: 40 * MB,
    types: /^(image\/(png|jpeg|webp|gif)|application\/(pdf|octet-stream))$/,
    label: "an image or PDF up to 40 MB",
  },
  music: { maxBytes: 100 * MB, types: /^audio\/mpeg$/, label: "an MP3 up to 100 MB" },
  broll: { maxBytes: 500 * MB, types: /^video\/mp4$/, label: "an MP4 up to 500 MB" },
};

/**
 * Check a file the browser put in storage before anything uses it, and delete
 * it when it is too big or the wrong type.
 * Returns an error message, or null when the file is fine.
 */
export async function uploadProblem(key, kind) {
  const rule = UPLOAD_LIMITS[kind];
  const info = await objectInfo(key);
  if (!info) return "Uploaded file not found. Try uploading it again.";
  if (info.size <= rule.maxBytes && rule.types.test(info.type ?? "")) return null;
  await remove([key]).catch(() => {});
  return `That file can't be used. Upload ${rule.label}.`;
}
