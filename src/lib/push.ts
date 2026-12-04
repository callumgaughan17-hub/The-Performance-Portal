/**
 * Web push (2026-12-03) — server-side sending with the web-push
 * library and VAPID keys.
 *
 * sendPushToUser() reads the user's rows from push_subscriptions
 * (service-role client, bypasses RLS) and sends one push per
 * subscribed device. Callers AWAIT it (see src/lib/notify.ts):
 * on Next 14 there is no `after()` / `waitUntil`, so awaiting is
 * the only way to stop the serverless function freezing mid-send
 * and silently dropping the push. The wait is bounded — one send
 * may take at most PUSH_SEND_TIMEOUT_MS, and sends run in
 * parallel, so a dead push endpoint can never hang the request
 * that triggered the notification. It NEVER throws: missing VAPID
 * keys, a missing table, or a failed send all just log and return,
 * so a push can never break the notification (or booking/payment)
 * that triggered it.
 *
 * Failures are LOGGED per subscription (push-service host +
 * status), never silent. Subscriptions that come back 404/410 are
 * expired — the push service has forgotten them — so they are
 * deleted. 401/403 means the VAPID auth itself failed: those rows
 * are KEPT (pruning would delete good subscriptions over a
 * server-side key problem) and the failure is logged loudly.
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
 * How long one push send may take before we stop waiting for it.
 * A dead push endpoint must never hang the request that triggered
 * the notification (a booking, a message, the 07:00 reminders).
 * Sends run in parallel, so this also caps the whole batch.
 */
const PUSH_SEND_TIMEOUT_MS = 5000;

/** Push-service host only — never log a full endpoint (it carries auth tokens). */
function endpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).hostname;
  } catch {
    return "unknown-host";
  }
}

/** Rejects after ms so a hung push send stops blocking the caller. */
function timeoutAfter(ms: number): Promise<never> {
  return new Promise((_, reject) => {
    setTimeout(() => reject(new Error(`push send timed out after ${ms}ms`)), ms);
  });
}

/**
 * Send a push to every device the user has subscribed. AWAITED by
 * callers — see the file header for why, and the timeout bound.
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
      Promise.race([
        webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          body,
        ),
        timeoutAfter(PUSH_SEND_TIMEOUT_MS),
      ]),
    ),
  );

  // Outcome per subscription, for the Vercel logs — a dead
  // subscription must be visible, not silent.
  let sent = 0;
  let failed = 0;
  const deadIds: string[] = [];
  results.forEach((r, i) => {
    const sub = subs[i];
    if (r.status === "fulfilled") {
      sent++;
      return;
    }
    failed++;
    const reason = r.reason as { statusCode?: number; message?: string } | null;
    const status = reason?.statusCode;
    console.error(
      `push failed: host=${endpointHost(sub.endpoint)} status=${status ?? "n/a"} ${reason?.message ?? ""}`,
    );
    // Prune dead subscriptions: 404/410 means the push service
    // has forgotten this endpoint (browser cleared, app removed).
    // 401/403 is a VAPID auth failure — a server-side key
    // problem, not a dead subscription — so those rows are kept
    // and the failure is logged loudly instead. 400 is ambiguous
    // (it can be a malformed request as well as an invalid
    // subscription), so it is logged and kept too. 429/5xx and
    // timeouts/network errors are transient — kept for retry.
    if (status === 404 || status === 410) {
      deadIds.push(sub.id);
    } else if (status === 401 || status === 403) {
      console.error(
        `push auth failed: host=${endpointHost(sub.endpoint)} — check the VAPID keys; subscription kept`,
      );
    }
  });
  console.log(
    `push user=${userId}: ${sent} sent, ${failed} failed, ${subs.length} subscription(s)`,
  );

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
