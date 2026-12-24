// Shows ClipForge's alerts, also while the site is closed. It has no fetch
// handler on purpose: it never touches how pages load.
// Sent by worker/src/lib/alerts.js as { title, body, url, tag }.

self.addEventListener("push", (event) => {
  let alert = {};
  try {
    alert = event.data.json();
  } catch {
    // Safari takes the permission away if a push shows nothing: always show one.
  }
  event.waitUntil(
    self.registration.showNotification(alert.title || "ClipForge", {
      body: alert.body || "Open ClipForge to see what's new.",
      icon: "/icon-192.png",
      badge: "/badge-96.png",
      // One alert per project: a newer one replaces it, and still makes a sound.
      tag: alert.tag || "clipforge",
      renotify: true,
      data: { url: alert.url || "/dashboard" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/dashboard", self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = tabs.find((tab) => new URL(tab.url).pathname === target.pathname);
      if (open) await open.focus();
      else await self.clients.openWindow(target.href);
    })()
  );
});
