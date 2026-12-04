import {
  markNotificationRead,
  markAllNotificationsRead,
} from "@/app/actions-stage4";
import { SubmitButton } from "@/app/submit-button";
import type { NotificationRow } from "@/lib/messages";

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
 * at the top. Email delivery is shown per row when known
 * (sent / failed / not_configured) — the in-app row is the record
 * that always exists, email is best-effort.
 * Shared by /coach/inbox and /pupil/inbox.
 */
export default function InboxList({
  notifications,
}: {
  notifications: NotificationRow[];
}) {
  const unread = notifications.filter((n) => !n.read_at).length;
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
        <div className="card text-center">
          <p className="font-display text-xl text-masters-800">Inbox empty</p>
          <p className="mt-2 text-sm text-slate-500">
            Booking, payment, lesson, feedback and drill notifications
            will land here — and by email too, once the coach sets up
            Resend (see the README).
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {notifications.map((n) => (
            <li
              key={n.id}
              className={`card space-y-1.5 ${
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
              {n.body ? <p className="text-sm text-slate-600">{n.body}</p> : null}
              <p className="text-xs text-slate-500">
                {new Date(n.created_at).toLocaleString("en-GB", {
                  day: "numeric",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                {n.email_status === "sent"
                  ? " · emailed"
                  : n.email_status === "not_configured"
                    ? " · email not set up"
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
          ))}
        </ul>
      )}
    </div>
  );
}
