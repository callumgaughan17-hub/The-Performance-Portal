/**
 * Stage 3 — lesson-tomorrow reminders.
 *
 * GET /api/reminders?secret=... — finds every lesson booked for
 * tomorrow and queues/sends a reminder notification to the pupil
 * and to the coach (in-app + email via Resend when configured).
 *
 * Guarded by REMINDER_SECRET: the request must carry it either as
 * the `secret` query param or the `x-reminder-secret` header, and
 * it must match the REMINDER_SECRET env var. Without the secret
 * set, the route refuses (503) — it never runs unguarded.
 *
 * No cron is set up in the app. To run this daily, add a free
 * Vercel Cron (Hobby plan allows daily crons) calling this URL
 * with the secret, or open the URL by hand each evening. See the
 * README Stage 3 section for the exact Vercel Cron step.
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
  if (!secret) {
    return NextResponse.json(
      {
        error:
          "Reminders are not configured — set REMINDER_SECRET in Vercel env vars (see README Stage 3), then call this URL with ?secret=YOUR_SECRET.",
      },
      { status: 503 },
    );
  }
  const url = new URL(req.url);
  const provided =
    url.searchParams.get("secret") ??
    req.headers.get("x-reminder-secret") ??
    "";
  if (provided !== secret) {
    return NextResponse.json({ error: "Wrong or missing reminder secret." }, { status: 401 });
  }

  const tomorrow = tomorrowIso();
  const admin = createAdminClient();
  const { data: bookings, error } = await admin
    .from("bookings")
    .select("id, pupil_id, coach_id, lesson_date, start_time")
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
    await createNotification({
      coachId: b.coach_id,
      pupilId: b.pupil_id,
      recipientRole: "pupil",
      kind: "lesson_reminder",
      title: `Lesson tomorrow — ${fmtTime(b.start_time)}`,
      body: `Reminder: your 60-minute lesson is ${when}. See you there.`,
      bookingId: b.id,
    });
    await createNotification({
      coachId: b.coach_id,
      pupilId: b.pupil_id,
      recipientRole: "coach",
      kind: "lesson_reminder",
      title: `Lesson tomorrow — ${who}, ${fmtTime(b.start_time)}`,
      body: `Reminder: ${who} has a 60-minute lesson ${when}.`,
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
