/**
 * Stage 3 — lesson-tomorrow reminders.
 *
 * GET /api/reminders — finds every lesson booked for tomorrow and
 * queues/sends a reminder notification to the pupil and to the
 * coach (in-app + email via Resend when configured).
 *
 * Auth — either of these passes:
 *  - REMINDER_SECRET, carried as the `secret` query param or the
 *    `x-reminder-secret` header (for calling the URL by hand), or
 *  - Vercel's automatic `Authorization: Bearer $CRON_SECRET`
 *    header, sent by the daily cron in vercel.json (CRON_SECRET is
 *    auto-provisioned by Vercel when a cron exists — there is
 *    nothing to set, and no secret lives in any file).
 * With neither secret set, the route refuses (503) — it never
 * runs unguarded.
 *
 * Cron: vercel.json runs this daily at 07:00 UTC
 * ("0 7 * * *"). Vercel crons run on UTC, and the Hobby plan
 * allows daily crons, so one daily cron is within the limit.
 *
 * Idempotency: a booking only gets one reminder — the route skips
 * any booking that already has a lesson_reminder notification.
 */
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { createNotification } from "@/lib/notify";
import { fmtDay, fmtTime, isoDay } from "@/lib/booking";

export const dynamic = "force-dynamic";

function tomorrowIso(): string {
  const t = new Date();
  return isoDay(new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1));
}

export async function GET(req: Request) {
  const secret = process.env.REMINDER_SECRET;
  const cronSecret = process.env.CRON_SECRET;
  if (!secret && !cronSecret) {
    return NextResponse.json(
      {
        error:
          "Reminders are not configured — set REMINDER_SECRET in Vercel env vars (see README Stage 3), then call this URL with ?secret=YOUR_SECRET. (The daily Vercel cron in vercel.json authenticates with CRON_SECRET instead, auto-provisioned by Vercel.)",
      },
      { status: 503 },
    );
  }
  const url = new URL(req.url);
  const provided =
    url.searchParams.get("secret") ??
    req.headers.get("x-reminder-secret") ??
    "";
  // Vercel's cron calls carry `Authorization: Bearer $CRON_SECRET`
  // automatically — accept that as well as the manual secret, so
  // the cron never needs a secret in the URL. Either secret being
  // set is enough; an unset one simply does not match.
  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length)
    : "";
  const manualOk = Boolean(secret) && provided !== "" && provided === secret;
  const cronOk = Boolean(cronSecret) && bearer !== "" && bearer === cronSecret;
  if (!manualOk && !cronOk) {
    return NextResponse.json({ error: "Wrong or missing reminder secret." }, { status: 401 });
  }

  const tomorrow = tomorrowIso();
  const admin = createAdminClient();
  const { data: bookings, error } = await admin
    .from("bookings")
    .select("id, pupil_id, coach_id, lesson_date, start_time, duration_mins")
    .eq("lesson_date", tomorrow)
    .eq("status", "booked")
    .order("start_time", { ascending: true });
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  const rows = (bookings ?? []) as {
    id: number;
    pupil_id: string;
    coach_id: string;
    lesson_date: string;
    start_time: string;
    duration_mins: number | null;
  }[];

  let sent = 0;
  let skipped = 0;
  for (const b of rows) {
    // Already reminded for this booking? Skip — one reminder only.
    const { data: already } = await admin
      .from("notifications")
      .select("id")
      .eq("booking_id", b.id)
      .eq("kind", "lesson_reminder")
      .limit(1);
    if (already?.length) {
      skipped++;
      continue;
    }
    const { data: pupil } = await admin
      .from("profiles")
      .select("full_name, email")
      .eq("id", b.pupil_id)
      .single();
    const who = (pupil as { full_name: string | null; email: string } | null)
      ?.full_name ??
      (pupil as { email: string } | null)?.email ??
      "Your pupil";
    const when = `tomorrow (${fmtDay(b.lesson_date)}) at ${fmtTime(b.start_time)}`;
    const mins = b.duration_mins ?? 60;
    await createNotification({
      coachId: b.coach_id,
      pupilId: b.pupil_id,
      recipientRole: "pupil",
      kind: "lesson_reminder",
      title: `Lesson tomorrow — ${fmtTime(b.start_time)}`,
      body: `Reminder: your ${mins}-minute lesson is ${when}. See you there.`,
      bookingId: b.id,
    });
    await createNotification({
      coachId: b.coach_id,
      pupilId: b.pupil_id,
      recipientRole: "coach",
      kind: "lesson_reminder",
      title: `Lesson tomorrow — ${who}, ${fmtTime(b.start_time)}`,
      body: `Reminder: ${who} has a ${mins}-minute lesson ${when}.`,
      bookingId: b.id,
    });
    sent++;
  }

  return NextResponse.json({
    date: tomorrow,
    lessonsFound: rows.length,
    remindersSent: sent,
    alreadySent: skipped,
  });
}
