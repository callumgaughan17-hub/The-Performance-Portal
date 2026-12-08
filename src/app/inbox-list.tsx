import Link from "next/link";
import {
  markNotificationRead,
  markAllNotificationsRead,
} from "@/app/actions-stage4";
import { SubmitButton } from "@/app/submit-button";
import { createClient } from "@/lib/supabase/server";
import type { NotificationRow } from "@/lib/messages";

/**
 * Message-kind notifications store only the first 100 chars of the
 * message (see sendMessage in actions-stage4). The inbox shows the
 * full message text inline, so for truncated rows fetch the message
 * that triggered the notification: the latest message in the thread
 * (the notification's coach_id + pupil_id) from the other side,
 * sent at or before the notification. Runs on the signed-in
 * (anon) client, so RLS scopes it to the viewer's own threads —
 * the same client the inbox pages and the Messages pages use.
 * Falls back to the stored (truncated) body when the messages
 * table is missing/unreadable or the lookup finds nothing.
 */
async function fullMessageBodies(
  notifications: NotificationRow[],
): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const truncated = notifications.filter(
    (
      n,
    ): n is NotificationRow & { coach_id: string; pupil_id: string } =>
      n.kind === "message" &&
      n.coach_id != null &&
      n.pupil_id != null &&
      n.body.endsWith("…"),
  );
  if (truncated.length === 0) return out;
  try {
    const supabase = createClient();
    const found = await Promise.all(
      truncated.map(async (n) => {
        const senderRole = n.recipient_role === "coach" ? "pupil" : "coach";
        const { data } = await supabase
          .from("messages")
          .select("body")
          .eq("coach_id", n.coach_id)
          .eq("pupil_id", n.pupil_id)
          .eq("sender_role", senderRole)
          .lte("created_at", n.created_at)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        return { id: n.id, body: data?.body ?? null };
      }),
    );
    for (const f of found) if (f.body) out.set(f.id, f.body);
  } catch {
    // Messages table missing / unreadable — rows keep their stored body.
  }
  return out;
}

/** Plain-English label for a notification kind. */
function kindLabel(kind: string): string {
  switch (kind) {
    case "booking_made":
      return "Lesson booked";
    case "booking_cancelled":
      return "Lesson cancelled";
    case "payment_receipt":
      return "Payment";
    case "credits_low":
      return "Credits low";
    case "credits_expired":
      return "Credits expired";
    case "lesson_reminder":
      return "Lesson reminder";
    case "feedback_ready":
      return "Feedback ready";
    case "drill_assigned":
      return "New drill";
    case "drill_completed":
      return "Drill completed";
    case "round_added":
      return "Round added";
    case "practice_logged":
      return "Practice logged";
    case "swing_uploaded":
      return "Swing uploaded";
    case "combine_completed":
      return "Combine completed";
    case "welcome":
      return "Welcome";
    case "coach_trial_ending":
      return "Coach trial ending";
    case "coach_trial_ended":
      return "Coach trial ended";
    case "coach_grace_ending":
      return "Grace period ending";
    case "coach_readonly":
      return "Account read-only";
    case "message":
      return "New message";
    default:
      return "Notification";
  }
}

/**
 * The Inbox list — every in-app notification for the signed-in
 * coach or pupil, newest first. Unread rows (read_at null) are
 * highlighted; each has a Mark read button, plus Mark all read
 * at the top. Long bodies are expandable (tap to read the full
 * text); message-kind rows show the full message text inline
 * (fetched from the messages table when the stored body was
 * truncated) and still link through to the full thread.
 * Email delivery is shown per row when known (sent / failed) —
 * except for message notifications, which never email by design,
 * so no email flag is shown for those. The in-app row is the
 * record that always exists; email is best-effort.
 * Shared by /coach/inbox and /pupil/inbox.
 */
export default async function InboxList({
  notifications,
  /** Where the full message thread lives ("/coach/messages" or
   *  "/pupil/messages") — message-kind rows link there. */
  messagesHref,
}: {
  notifications: NotificationRow[];
  messagesHref?: string;
}) {
  const unread = notifications.filter((n) => !n.read_at).length;
  // Full text for truncated message-kind rows (empty map when
  // there are none — no extra query in that case).
  const fullBodies = await fullMessageBodies(notifications);
  return (
    <div className="space-y-3">
      {notifications.length > 0 && unread > 0 ? (
        <form action={markAllNotificationsRead} className="flex justify-end">
          <SubmitButton
            className="btn-secondary w-auto px-4 py-2"
            pendingLabel="Marking read…"
          >
            Mark all read ({unread})
          </SubmitButton>
        </form>
      ) : null}
      {notifications.length === 0 ? (
        <div className="card box-dark text-center">
          <p className="font-display text-xl text-masters-800">Inbox empty</p>
          <p className="mt-2 text-sm text-slate-500">
            Booking, payment, lesson, feedback and drill notifications
            will land here — and by email too.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {notifications.map((n) => {
            // Message-kind rows show the full message text inline
            // (from the messages table when the stored body was
            // truncated); every other kind shows its stored body.
            const body =
              n.kind === "message" ? (fullBodies.get(n.id) ?? n.body) : n.body;
            return (
            <li
              key={n.id}
              className={`card box-dark space-y-1.5 ${
                n.read_at ? "" : "border-l-4 border-l-azalea-400 bg-azalea-50/40"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <p
                  className={`text-sm ${
                    n.read_at ? "font-medium text-slate-800" : "font-bold text-slate-900"
                  }`}
                >
                  {n.title}
                </p>
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                  {kindLabel(n.kind)}
                </span>
              </div>
              {body ? (
                body.length > 140 ? (
                  <details className="text-sm text-slate-600">
                    <summary className="cursor-pointer">
                      {body.slice(0, 137)}…{" "}
                      <span className="font-semibold text-masters-700 underline">Show more</span>
                    </summary>
                    <p className="mt-1">{body}</p>
                  </details>
                ) : (
                  <p className="text-sm text-slate-600">{body}</p>
                )
              ) : null}
              {n.kind === "message" && messagesHref ? (
                <p className="text-sm">
                  <Link href={messagesHref} className="font-semibold text-masters-700 underline">
                    Read the full message →
                  </Link>
                </p>
              ) : null}
              <p className="text-xs text-slate-500">
                {new Date(n.created_at).toLocaleString("en-GB", {
                  day: "numeric",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                {n.kind === "message"
                  ? ""
                  : n.email_status === "sent"
                    ? " · emailed"
                    : n.email_status === "failed"
                      ? " · email failed"
                      : ""}
              </p>
              {!n.read_at ? (
                <form action={markNotificationRead}>
                  <input type="hidden" name="notification_id" value={n.id} />
                  <SubmitButton
                    className="btn-secondary w-auto px-4 py-2"
                    pendingLabel="Marking read…"
                  >
                    Mark read
                  </SubmitButton>
                </form>
              ) : null}
            </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
