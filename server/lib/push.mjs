// Web Push: a driver has to hear about a booking without keeping the app open.
//
// The browser/app subscribes once (a PushSubscription: endpoint + two keys),
// we store it against the user, and every new open trip sends a small
// encrypted notification to every verified driver on that corridor.
//
// Nothing here is required for the app to work. With no VAPID keys configured
// `enabled` stays false and send() is a no-op, which keeps local runs, tests
// and the Render free tier working with no setup at all.
import { createRequire } from "node:module";
// web-push is CommonJS; package.json says type:module, so require it by hand.
const webpush = createRequire(import.meta.url)("web-push");

const PUBLIC = (process.env.VAPID_PUBLIC_KEY || "").trim();
const PRIVATE = (process.env.VAPID_PRIVATE_KEY || "").trim();
const SUBJECT = (process.env.VAPID_SUBJECT || "mailto:support@sawarisindh.pk").trim();

export const enabled = Boolean(PUBLIC && PRIVATE);

if (enabled) {
  try {
    webpush.setVapidDetails(SUBJECT, PUBLIC, PRIVATE);
  } catch (error) {
    // A malformed key must not take the API down: bookings matter more than
    // notifications. The operator sees it once in the log.
    console.error("VAPID keys ghalat hain, notification band:", error.message);
  }
}

export function publicKey() {
  return enabled ? PUBLIC : "";
}

// The row id is user + endpoint tail. Including the user is what makes a
// re-subscribe an update instead of a second row: the store has no delete, so
// "subscribe again" has to be idempotent on its own.
export function subscriptionId(userId, endpoint) {
  return (String(userId || "") + "|" + String(endpoint || "").slice(-80)).slice(0, 120);
}

export function subscriptionRow(userId, sub, now = Date.now()) {
  const keys = sub && sub.keys ? sub.keys : {};
  return {
    kind: "pushsub",
    id: subscriptionId(userId, sub && sub.endpoint),
    p: userId,
    s: "on",
    t: now,
    body: { endpoint: String(sub && sub.endpoint || ""), keys: { p256dh: keys.p256dh || "", auth: keys.auth || "" } },
  };
}

// Turning notifications off keeps the row and flips a flag. The store only
// inserts and updates (a delete would have to fight the revision check), and a
// dead row is harmless: the fan-out filters on s === "on".
export function offRow(userId, endpoint, now = Date.now()) {
  return { kind: "pushsub", id: subscriptionId(userId, endpoint), p: userId, s: "off", t: now, body: null };
}

export function validSubscription(sub) {
  return Boolean(
    sub && typeof sub.endpoint === "string" && /^https:\/\//.test(sub.endpoint) &&
    sub.keys && typeof sub.keys.p256dh === "string" && sub.keys.p256dh.length > 20 &&
    typeof sub.keys.auth === "string" && sub.keys.auth.length > 8
  );
}

// The payload is deliberately tiny: the OS shows this text and nothing else,
// and a driver reads it on a locked screen.
export function bookingPayload(trip) {
  const from = trip.from || "";
  const to = trip.to || "";
  const fare = Math.round(Number(trip.fare || 0) / 100);
  return {
    title: `${from} → ${to}`,
    body: `Nai booking · Rs ${fare} · ${trip.passengers || 1} sawari`,
    trip: trip.id,
    url: "/app",
    // `kind` lets the page tell a booking ping apart from everything else when
    // it is already open, so it can show the right line in the in-app banner.
    kind: "book",
  };
}

// The other four events. Each one names the other party, because a locked
// screen has no context: "Rs 1,450 ka offer" means nothing without the driver's
// name, and "offers accept ho gayi" means nothing without the pickup.
//
// fare arrives in paisa everywhere in this codebase; dividing here once keeps
// the rounding in one place instead of three.
const rupees = (paisa) => Math.round(Number(paisa || 0) / 100);

export function offerPayload(trip, driver) {
  return {
    title: `${driver && driver.name ? driver.name : "Driver"} ne offer bheja`,
    body: `${trip.from || ""} → ${trip.to || ""} · Rs ${rupees(trip.fare)}`,
    trip: trip.id,
    url: "/app",
    kind: "offer",
  };
}

export function acceptedPayload(trip) {
  return {
    title: "Aapki offer qabool ho gayi",
    body: `${trip.from || ""} → ${trip.to || ""} · Rs ${rupees(trip.fare)} · ${trip.pickup || "pickup"}`,
    trip: trip.id,
    url: "/app",
    kind: "accepted",
  };
}

export function startedPayload(trip, forDriver) {
  return {
    title: forDriver ? "Ride shuru ho gayi" : "Aapki ride shuru ho gayi",
    body: `${trip.from || ""} → ${trip.to || ""} · ${trip.pickup || "pickup"}`,
    trip: trip.id,
    url: "/app",
    kind: "started",
  };
}

export function finishedPayload(trip, forDriver) {
  return {
    title: "Ride mukammal",
    body: forDriver
      ? `${trip.from || ""} → ${trip.to || ""} · Rs ${rupees(trip.fare)} cash`
      : `${trip.from || ""} → ${trip.to || ""} · Rs ${rupees(trip.fare)}`,
    trip: trip.id,
    url: "/app",
    kind: "finished",
  };
}

export function cancelledPayload(trip, byPassenger) {
  return {
    title: "Booking cancel ho gayi",
    body: byPassenger
      ? `${trip.from || ""} → ${trip.to || ""} · musafir ne cancel ki`
      : `${trip.from || ""} → ${trip.to || ""} · driver ne cancel ki`,
    trip: trip.id,
    url: "/app",
    kind: "cancelled",
  };
}

// Returns { sent, failed, gone } where `gone` lists subscriptions the push
// service said no longer exist (410/404) so the caller can delete them.
// Tests replace the transport, because a real push has to be signed and
// delivered to an HTTPS endpoint that does not exist on a build machine. The
// queueing, the payload and the dead-subscription bookkeeping all still run.
let transport = (sub, body) => webpush.sendNotification(
  { endpoint: sub.endpoint, keys: sub.keys }, body, { TTL: 900, urgency: "high" }
);
export function useTransport(fn) { transport = fn; }

export async function send(subscriptions, payload) {
  if (!enabled || !subscriptions.length) return { sent: 0, failed: 0, gone: [], skipped: true };
  const body = JSON.stringify(payload);
  const gone = [];
  let sent = 0;
  let failed = 0;
  await Promise.all(subscriptions.map(async (sub) => {
    try {
      await transport(sub, body);
      sent += 1;
    } catch (error) {
      // 404/410 means the browser threw the subscription away. Anything else
      // (429, 500) is worth retrying on the next booking, so keep the row.
      if (error && (error.statusCode === 404 || error.statusCode === 410)) gone.push(sub.endpoint);
      else failed += 1;
    }
  }));
  return { sent, failed, gone };
}
