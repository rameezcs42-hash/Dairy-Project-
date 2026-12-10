// Sawari Sindh service worker.
//
// Its whole job is to show a notification when the app is not open. Android
// keeps this file alive after the WebView is closed, which is exactly the case
// that matters: a driver parked on the Thatta road is not staring at the app.
//
// No caching, no offline mode. A stale fare or a stale booking on screen is
// worse than a spinner, so every request goes to the network.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  const title = data.title || "Sawari Sindh";
  const options = {
    body: data.body || "Nai booking aayi hai.",
    icon: "/icon.png",
    badge: "/icon.png",
    tag: data.trip ? "trip-" + data.trip : "booking",
    // One booking, one notification. A driver with 3 phones in the car should
    // not see the same notification three times.
    renotify: true,
    requireInteraction: true,
    vibrate: [80, 40, 80],
    data: { url: data.url || "/app", trip: data.trip || "" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/app";
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of all) {
      if (client.url.includes("/app")) {
        await client.focus();
        if (client.navigate) client.navigate(target);
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
