/**
 * Web push (2026-12-03) — server-side sending with the web-push
 * library and VAPID keys.
 *
 * sendPushToUser() reads the user's rows from push_subscriptions
 * (service-role client, bypasses RLS) and sends one push per
 * subscribed device. It NEVER throws: missing VAPID keys, a
 * missing table, or a failed send all just log and return, so a
 * push can never break the notification (or booking/payment) that
 * triggered it. Subscriptions that come back 404/410 are expired
 * — the push service has forgotten them — so they are deleted.
 *
 * VAPID keys live in Vercel env vars: NEXT_PUBLIC_VAPID_PUBLIC_KEY
 * (also used by the browser to subscribe) and VAPID_PRIVATE_KEY
 * (server-only). VAPID subject: mailto:info@theperformanceportal.co.uk.
 */
import { createAdminClient } from "@/lib/supabase/server";

export type PushPayload = {
  title: string;
  body: string;
  /** Path to open when the notification is tapped, e.g. "/pupil/bookings". */
  url?: string;
  /** Groups/replaces notifications with the same tag. */
  tag?: string;
};

type PushSubscriptionRow = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

function vapidDetails(): {
  subject: string;
  publicKey: string;
  privateKey: string;
} | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  return {
    subject: "mailto:info@theperformanceportal.co.uk",
    publicKey,
    privateKey,
  };
}

/**
 * Send a push to every device the user has subscribed. Fire-and-
 * forget: callers do not await this (see src/lib/notify.ts).
 */
export async function sendPushToUser(
  userId: string,
  payload: PushPayload,
): Promise<void> {
  const vapid = vapidDetails();
  if (!vapid) {
    // Keys not set yet (SQL/env still being wired up) — push is
    // simply off, and the in-app notification still lands.
    console.log("push skipped: VAPID keys not configured");
    return;
  }
  let subs: PushSubscriptionRow[] = [];
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("user_id", userId);
    if (error) {
      console.error("push subscription read failed:", error.message);
      return;
    }
    subs = (data ?? []) as PushSubscriptionRow[];
  } catch (err) {
    console.error("push subscription read failed:", err);
    return;
  }
  if (subs.length === 0) return;

  // Lazy require so web-push (Node-only) never lands in a client
  // bundle — this lib is imported by server code only, but the
  // require keeps it out of any accidental client graph too.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const webpush = require("web-push") as typeof import("web-push");
  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

  const body = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url ?? "/",
    tag: payload.tag ?? "tpp",
  });

  const results = await Promise.allSettled(
    subs.map((sub) =>
      webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        body,
      ),
    ),
  );

  // Prune dead subscriptions: 404/410 means the push service has
  // forgotten this endpoint (browser cleared, app removed).
  const deadIds = subs
    .filter((_, i) => {
      const r = results[i];
      if (r.status !== "rejected") return false;
      const status = (r.reason as { statusCode?: number } | null)
        ?.statusCode;
      return status === 404 || status === 410;
    })
    .map((s) => s.id);
  if (deadIds.length > 0) {
    try {
      const admin = createAdminClient();
      await admin.from("push_subscriptions").delete().in("id", deadIds);
      console.log(`push pruned ${deadIds.length} expired subscription(s)`);
    } catch (err) {
      console.error("push prune failed:", err);
    }
  }
}
