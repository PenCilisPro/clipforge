import { apiFetch } from "@/lib/api";

/**
 * "Your clips are ready" alerts for this browser (Web Push). The switch is per
 * browser: turning it on here says nothing about the user's other devices.
 */

export type AlertsState =
  | "on"
  | "off"
  /** The user said no in the browser's own question; only its settings can undo that. */
  | "blocked"
  /** iPhone or iPad in a normal tab: Apple only allows alerts from the Home Screen. */
  | "needs-home-screen"
  | "unsupported";

/** Whose alerts this browser gets, and when it last told the server. */
const SAVED_KEY = "cf-alerts:v1";
const DAY_MS = 24 * 60 * 60 * 1000;

function saved(): { user: string; at: number } | null {
  try {
    return JSON.parse(localStorage.getItem(SAVED_KEY) ?? "null");
  } catch {
    return null;
  }
}

function isAppleMobile() {
  // iPads say they are Macs; Macs have no touch screen.
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
}

function isSupported() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

export async function alertsState(userId: string): Promise<AlertsState> {
  if (!isSupported()) {
    const onHomeScreen = window.matchMedia("(display-mode: standalone)").matches;
    return isAppleMobile() && !onHomeScreen ? "needs-home-screen" : "unsupported";
  }
  if (Notification.permission === "denied") return "blocked";
  return saved()?.user === userId && (await currentSubscription()) ? "on" : "off";
}

/** Call straight from a tap: browsers ignore the permission question otherwise. */
export async function turnOnAlerts(userId: string): Promise<AlertsState> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "blocked" : "off";
  await register(userId);
  return "on";
}

async function register(userId: string) {
  const { public_key: key } = await apiFetch<{ public_key: string | null }>("/api/alerts");
  if (!key) throw new Error("Alerts aren't set up on the server yet.");

  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  let subscription = await pushManager.getSubscription();
  if (subscription && toBase64Url(subscription.options.applicationServerKey) !== key) {
    // Made with an older server key, so nothing would arrive any more.
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });

  const { endpoint, keys } = subscription.toJSON();
  await apiFetch("/api/alerts/device", { method: "PUT", body: { endpoint, keys } });
  localStorage.setItem(SAVED_KEY, JSON.stringify({ user: userId, at: Date.now() }));
}

function toBase64Url(buffer: ArrayBuffer | null) {
  if (!buffer) return "";
  return btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function sendTestAlert() {
  const subscription = await currentSubscription();
  if (!subscription) throw new Error("Alerts are off in this browser");
  await apiFetch("/api/alerts/test", { method: "POST", body: { endpoint: subscription.endpoint } });
}

/** Also runs on sign-out, so the next person on this browser gets no alerts. */
export async function turnOffAlerts() {
  if (!saved()) return;
  localStorage.removeItem(SAVED_KEY);
  const subscription = await currentSubscription();
  if (!subscription) return;
  // Enough by itself: the push service then refuses the address and the
  // server drops it. Telling the server now is only tidier.
  await subscription.unsubscribe();
  await apiFetch("/api/alerts/device", {
    method: "DELETE",
    body: { endpoint: subscription.endpoint },
    timeoutMs: 4000,
  }).catch(() => {});
}

/**
 * On opening the dashboard: once a day, tell the server this browser still
 * wants alerts, which repairs a lost or outdated sign-up. One database write.
 */
export async function keepAlertsAlive(userId: string) {
  const current = saved();
  if (!current || !isSupported() || Notification.permission !== "granted") return;
  if (current.user !== userId) return turnOffAlerts();
  if (Date.now() - current.at > DAY_MS) await register(userId);
}
