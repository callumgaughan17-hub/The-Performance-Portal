import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Stage 3 — notifications: one in-app row + an email attempt.
 *
 * createNotification() always writes the notifications row (the
 * in-app notification the coach/pupil sees), then tries email via
 * src/lib/email.ts and updates the row's email_status to
 * 'sent' / 'failed' / 'not_configured'. Email is best-effort: a
 * failed or unconfigured send never blocks the booking/payment
 * that triggered it. A coach who switched an email pref off in
 * /coach/settings gets email_status 'muted' instead — no email
 * attempt, in-app row still created (see coachEmailPrefFor).
 *
 * The recipient's email address is read from their profiles row —
 * never typed in by the caller.
 *
 * One exception is structural, not caller-dependent: the
 * "message" kind NEVER emails — chat messages get an in-app row
 * + push only. Even a future caller that forgets skipEmail cannot
 * email a message (see neverEmail in createNotification).
 */
import { createAdminClient } from "@/lib/supabase/server";
import { fmtCredits, poolCreditsLeft } from "@/lib/booking";
import { sendEmail } from "@/lib/email";
import { sendPushToUser } from "@/lib/push";

export type NotificationKind =
  | "booking_made"
  | "booking_cancelled"
  | "payment_receipt"
  | "credits_low"
  | "credits_expired"
  | "lesson_reminder"
  | "feedback_ready"
  | "drill_assigned"
  | "drill_completed"
  | "round_added"
  | "practice_logged"
  | "swing_uploaded"
  | "combine_completed"
  | "reward_earned"
  | "reward_approved"
  | "tier_upgraded"
  | "tier_cancelled"
  | "lesson_note"
  | "trial_ending"
  | "trial_ended"
  | "coach_trial_ending"
  | "coach_trial_ended"
  | "coach_grace_ending"
  | "coach_readonly"
  | "welcome"
  | "message"
  | "group_session_result";

/**
 * Which email_notify_* column gates a coach notification kind.
 * Bookings, payments and reminders each have their own switch in
 * /coach/settings; pupil-activity kinds (rounds, practice, swings
 * and Combine tests) share the email_notify_activity switch;
 * every other kind emails as before.
 */
function coachEmailPrefFor(kind: NotificationKind): string | null {
  switch (kind) {
    case "booking_made":
    case "booking_cancelled":
      return "email_notify_bookings";
    case "payment_receipt":
    case "credits_low":
    case "credits_expired":
      return "email_notify_payments";
    case "lesson_reminder":
      return "email_notify_reminders";
    case "round_added":
    case "practice_logged":
    case "swing_uploaded":
    case "combine_completed":
      return "email_notify_activity";
    default:
      return null;
  }
}

/**
 * Which page a push notification opens when tapped, for this
 * notification kind and recipient. drill_completed goes to the
 * coach's view of that pupil (their profile page, which carries
 * the drills section) — so pass the pupil id through.
 */
function pushUrlFor(
  kind: NotificationKind,
  role: "coach" | "pupil",
  pupilId?: string | null,
): string {
  const base = role === "coach" ? "/coach" : "/pupil";
  switch (kind) {
    case "message":
      return `${base}/messages`;
    case "booking_made":
    case "booking_cancelled":
    case "lesson_reminder":
    case "lesson_note":
    case "payment_receipt":
    case "credits_low":
    case "credits_expired":
      // Coach bookings live on the merged Diary page now
      // (/coach/bookings redirects there); pupil bookings stay
      // on /pupil/bookings.
      return role === "coach" ? "/coach/diary" : "/pupil/bookings";
    case "feedback_ready":
      return role === "pupil" ? "/pupil/swings" : "/coach/swings";
    case "drill_assigned":
      return "/pupil/practice#this-weeks-drills";
    case "drill_completed":
      return role === "coach" && pupilId ? `/coach/pupil/${pupilId}` : "/pupil/practice#this-weeks-drills";
    case "round_added":
    case "practice_logged":
    case "swing_uploaded":
    case "combine_completed":
      // Coach notifications for pupil activity open the coach's
      // view of that pupil, like drill_completed.
      return role === "coach" && pupilId ? `/coach/pupil/${pupilId}` : base;
    case "reward_earned":
    case "reward_approved":
      return `${base}/rewards`;
    case "group_session_result":
      // Pupils land on their Test Centre, where their group
      // session results and final position are listed.
      return role === "pupil" ? "/pupil/test-area#group-sessions" : "/coach/group-sessions";
    case "tier_upgraded":
    case "tier_cancelled":
    case "trial_ending":
    case "trial_ended":
      return role === "pupil" ? "/pupil/plan" : "/coach";
    case "coach_trial_ending":
    case "coach_trial_ended":
    case "coach_grace_ending":
    case "coach_readonly":
      // Coach billing notices open Settings → Billing, where the
      // subscribe button lives.
      return "/coach/settings";
    default:
      return base;
  }
}

export async function createNotification(input: {
  coachId: string | null;
  pupilId: string | null;
  recipientRole: "coach" | "pupil";
  kind: NotificationKind;
  title: string;
  body: string;
  bookingId?: number | null;
  paymentId?: number | null;
  /** Set to skip the email attempt (e.g. dedupe-only rows). */
  skipEmail?: boolean;
}): Promise<{ id: number | null; emailStatus: string }> {
  const admin = createAdminClient();
  // The "message" kind NEVER emails — chat messages get an in-app
  // row + push only, so a chatty thread never spams anyone's
  // inbox. Structural (not caller-dependent): even a future caller
  // that forgets skipEmail cannot email a message.
  const neverEmail = input.kind === "message";
  // Who is this for, and what email do we send it to?
  let emailTo: string | null = null;
  // Coach recipients: honour their email prefs (Settings). The
  // pref columns only exist once supabase/schema-settings.sql has
  // been run, so the read is error-tolerant — if it fails, email
  // exactly as before (prefs default to on).
  let coachEmailMuted = false;
  const targetId =
    input.recipientRole === "coach" ? input.coachId : input.pupilId;
  if (targetId) {
    if (input.recipientRole === "coach") {
      const prefCol = coachEmailPrefFor(input.kind);
      if (prefCol) {
        const { data: withPrefs, error: prefsError } = await admin
          .from("profiles")
          .select(`email, ${prefCol}`)
          .eq("id", targetId)
          .single();
        if (!prefsError && withPrefs) {
          emailTo = (withPrefs as { email: string }).email ?? null;
          if ((withPrefs as Record<string, unknown>)[prefCol] === false) {
            coachEmailMuted = true;
          }
        }
      }
    }
    if (emailTo === null && !coachEmailMuted) {
      // Pupil recipients, coach kinds with no pref switch, or the
      // pref read above failed (columns not there yet): plain read.
      const { data: profile } = await admin
        .from("profiles")
        .select("email")
        .eq("id", targetId)
        .single();
      emailTo = (profile as { email: string } | null)?.email ?? null;
    }
  }

  const { data: row, error } = await admin
    .from("notifications")
    .insert({
      coach_id: input.coachId,
      pupil_id: input.pupilId,
      recipient_role: input.recipientRole,
      kind: input.kind,
      title: input.title,
      body: input.body,
      email_to: emailTo,
      email_status: "queued",
      booking_id: input.bookingId ?? null,
      payment_id: input.paymentId ?? null,
    })
    .select("id")
    .single();
  if (error || !row) {
    // The in-app notification is best-effort too — never break a
    // booking or payment because the notification insert failed.
    console.error("createNotification insert failed:", error?.message);
    return { id: null, emailStatus: "failed" };
  }

  // Stage 11 — log every created notification so the Vercel logs
  // prove delivery (id + kind + recipient). This is how a
  // feedback_ready / drill_assigned row is confirmed to have
  // reached the pupil's Inbox, which the coach's Inbox can never
  // show (those kinds are addressed to the pupil by design).
  console.log(
    `notification created: id=${row.id} kind=${input.kind} recipient=${input.recipientRole}`,
  );

  // Web push: the same notification, as a device push. AWAITED —
  // this project is on Next 14, which has no `after()` /
  // `waitUntil`, so awaiting is the only way to stop the
  // serverless function freezing mid-send and silently dropping
  // the push (which is what happened to Nik: his subscriptions
  // exist server-side, yet nothing ever arrived). The wait is
  // bounded inside sendPushToUser (5s per subscription, sends in
  // parallel), so a dead push endpoint can't hang the request —
  // and sendPushToUser never throws, so a push failure still
  // can't break the in-app notification (or the booking /
  // payment behind it). This also covers the 07:00 lesson
  // reminders and chat messages, which all go through
  // createNotification.
  if (targetId) {
    try {
      await sendPushToUser(targetId, {
        title: input.title,
        body: input.body,
        url: pushUrlFor(input.kind, input.recipientRole, input.pupilId),
        tag: `${input.kind}-${input.bookingId ?? input.paymentId ?? row.id}`,
      });
    } catch (err) {
      // Already logged inside sendPushToUser; never reject.
      console.error("push send failed:", err instanceof Error ? err.message : err);
    }
  }

  if (coachEmailMuted) {
    // The coach switched this email off in Settings: no email
    // attempt, and the row records 'muted' (needs the
    // schema-settings.sql email_status value). The in-app
    // notification above was still created.
    console.log(
      `notification email muted by coach pref: id=${row.id} kind=${input.kind} recipient=coach`,
    );
    await admin
      .from("notifications")
      .update({ email_status: "muted" })
      .eq("id", row.id);
    return { id: row.id, emailStatus: "muted" };
  }

  if (input.skipEmail || neverEmail || !emailTo) {
    const status =
      input.skipEmail || neverEmail ? "not_configured" : "failed";
    await admin
      .from("notifications")
      .update({ email_status: status })
      .eq("id", row.id);
    return { id: row.id, emailStatus: status };
  }

  const sent = await sendEmail({
    to: emailTo,
    subject: `The Performance Portal — ${input.title}`,
    text: `${input.title}\n\n${input.body}\n\n— The Performance Portal`,
  });
  if (!sent.ok) {
    // Log the Resend error so a failed send is diagnosable from the
    // Vercel logs (the notification row only stores the status).
    console.error("email send failed:", sent.error ?? sent.status);
  }
  const emailStatus = sent.ok
    ? "sent"
    : sent.status === "not_configured"
      ? "not_configured"
      : "failed";
  await admin
    .from("notifications")
    .update({ email_status: emailStatus })
    .eq("id", row.id);
  return { id: row.id, emailStatus };
}

/**
 * Welcome message for a brand-new account (Dec 2026).
 *
 * Fires once, on the first dashboard load after sign-up: the
 * dashboard is the first page a confirmed user lands on, so the
 * message is waiting in their Inbox with a first step in it
 * (pupil: set a handicap goal, then upload a first swing once
 * they've joined their coach; coach: diary hours + packages in
 * Settings, then share the invite code). It goes through
 * createNotification like every other kind, so it also emails.
 *
 * Existing accounts never get one — the cutoff below is the day
 * the feature shipped, and profiles created before it are
 * skipped. A partial unique index (supabase/schema-welcome-
 * notification.sql) backstops the existence check against two
 * dashboard loads racing each other.
 */
const WELCOME_CUTOFF_ISO = "2026-12-05T00:00:00.000Z";

export async function ensureWelcomeNotification(profile: {
  id: string;
  role: "coach" | "pupil";
  full_name: string | null;
  coach_id: string | null;
  created_at: string | null;
}): Promise<void> {
  try {
    if (!profile.created_at || profile.created_at < WELCOME_CUTOFF_ISO)
      return;
    const admin = createAdminClient();
    const idCol = profile.role === "coach" ? "coach_id" : "pupil_id";
    const { data: existing } = await admin
      .from("notifications")
      .select("id")
      .eq("kind", "welcome")
      .eq(idCol, profile.id)
      .limit(1);
    if (existing && existing.length > 0) return;
    const first = (profile.full_name ?? "").trim().split(/\s+/)[0];
    const hi = first ? `Hi ${first}, ` : "";
    const body =
      profile.role === "coach"
        ? `${hi}welcome aboard! Set your diary hours and packages in Settings, then share your invite code to bring in your first pupil.`
        : `${hi}welcome aboard! Start with your handicap goal in Targets & Goals, then upload your first swing — join a coach later if you'd like feedback on it.`;
    await createNotification({
      coachId: profile.role === "coach" ? profile.id : profile.coach_id,
      pupilId: profile.role === "pupil" ? profile.id : null,
      recipientRole: profile.role,
      kind: "welcome",
      title: "Welcome to The Performance Portal",
      body,
    });
  } catch (err) {
    // Best-effort: a failed welcome must never break the dashboard.
    console.error(
      "ensureWelcomeNotification failed:",
      err instanceof Error ? err.message : err,
    );
  }
}

/**
 * After a booking uses a credit, warn the coach and the pupil when
 * the pupil is down to 1 credit or fewer on any usable credit row.
 * Called from the booking actions; no-ops when nothing is low.
 * A fresh warning is only queued when the pupil has 1 or fewer
 * credits left in total across usable rows.
 */

/**
 * A pupil just bought credits, so an earlier "out of lesson
 * credits" warning no longer describes their state — mark any
 * unread ones read so the inbox stops telling them they have no
 * credits when they do. The rows stay in history; only the
 * unread flag clears. Best-effort: a failure here must never
 * break the payment that just succeeded.
 */
export async function resolveLowCreditNotices(
  admin: SupabaseClient,
  pupilId: string,
): Promise<void> {
  try {
    await admin
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("pupil_id", pupilId)
      .eq("kind", "credits_low")
      .is("read_at", null);
  } catch (e) {
    console.error("resolveLowCreditNotices failed:", e instanceof Error ? e.message : e);
  }
}
/**
 * This week's drill progress for the "drill_completed" email body.
 * The title already says WHICH drill the pupil completed, so the
 * body says how far through the week they are instead of repeating
 * it ("That's 2 of 3 drills done this week."). Returns null when
 * the ticked drill is not one of this week's set (e.g. an
 * earlier-week drill ticked off late) or the read fails — the
 * caller then falls back to a plain "Marked done."
 *
 * "This week" is Mon–Sun by created_at, the same rule as
 * maybeIssueCoffeeReward in src/lib/rewards.ts. The Monday
 * calculation is duplicated here because rewards.ts imports
 * createNotification from this file — importing its weekMondayIso
 * back would be circular. Keep the two in sync.
 */
function mondayIso(date = new Date()): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay(); // 0 = Sunday
  d.setDate(d.getDate() - ((day + 6) % 7));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}

export async function weekDrillProgress(
  admin: SupabaseClient,
  pupilId: string,
  drillId: number,
): Promise<{ done: number; total: number } | null> {
  try {
    const { data, error } = await admin
      .from("drill_assignments")
      .select("drill_id, completed, created_at")
      .eq("pupil_id", pupilId);
    if (error || !data) return null;
    const monday = mondayIso();
    const rows = (
      data as {
        drill_id: number;
        completed: boolean;
        created_at: string | null;
      }[]
    ).filter((r) => (r.created_at ?? "").slice(0, 10) >= monday);
    if (!rows.some((r) => r.drill_id === drillId)) return null;
    return {
      done: rows.filter((r) => r.completed).length,
      total: rows.length,
    };
  } catch {
    return null;
  }
}

export async function maybeNotifyLowCredits(input: {
  coachId: string;
  pupilId: string;
  pupilName: string;
}): Promise<void> {
  const admin = createAdminClient();
  const { data: credits } = await admin
    .from("package_credits")
    .select("lessons_total, lessons_used, expires_at, duration_mins")
    .eq("pupil_id", input.pupilId)
    .eq("coach_id", input.coachId);
  const rows = (credits ?? []) as {
    lessons_total: number;
    lessons_used: number;
    expires_at: string | null;
    duration_mins: number | null;
  }[];
  // Per pool — a pool the pupil never bought into is not "low".
  const left30 = poolCreditsLeft(rows, 30);
  const left60 = poolCreditsLeft(rows, 60);
  const has30 = rows.some((c) => (c.duration_mins ?? 60) === 30);
  const has60 = rows.some((c) => (c.duration_mins ?? 60) === 60);
  const low30 = has30 && left30 <= 1;
  const low60 = has60 && left60 <= 1;
  if (!low30 && !low60) return;
  // "no 30-minute credits" / "1 60-minute credit" / "2 30-minute credits".
  const poolLabel = (left: number, dur: number) =>
    left === 0
      ? `no ${dur}-minute credits`
      : `${fmtCredits(left)} ${dur}-minute credit${left === 1 ? "" : "s"}`;
  const lowLabels: string[] = [];
  if (low30) lowLabels.push(poolLabel(left30, 30));
  if (low60) lowLabels.push(poolLabel(left60, 60));
  const joined = lowLabels.join(" and ");
  const allOut = low30 && left30 === 0 && low60 && left60 === 0;
  await createNotification({
    coachId: input.coachId,
    pupilId: input.pupilId,
    recipientRole: "coach",
    kind: "credits_low",
    title: allOut
      ? `${input.pupilName} is out of lesson credits`
      : `${input.pupilName} has ${joined} left`,
    body: allOut
      ? `${input.pupilName} has no lesson credits left. They will need to buy a package before booking another lesson.`
      : `${input.pupilName} has ${joined} left. Time to suggest the next package.`,
  });
  await createNotification({
    coachId: input.coachId,
    pupilId: input.pupilId,
    recipientRole: "pupil",
    kind: "credits_low",
    title: allOut
      ? "You are out of lesson credits"
      : `You have ${joined} left`,
    body: allOut
      ? "You have no lesson credits left. Buy a package from Bookings to book your next lesson."
      : `You have ${joined} left. Buy your next package from Bookings so you can keep booking lessons.`,
  });
}
