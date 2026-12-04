/**
 * 30-day free trial sweep — ends expired trials, nudges trials
 * about to end.
 *
 * GET /api/trial-sweep — finds every pupil_subscriptions row with
 * status 'trial' and, for each:
 *  - ended already (current_period_end <= now): drops the pupil
 *    back to Free (status 'expired') and sends a 'trial_ended'
 *    notification to the pupil;
 *  - ending within PRICING.pupil.trial.nudgeDaysBeforeEnd (3 days):
 *    sends a 'trial_ending' notification once — a pupil who
 *    already has one is skipped, so the nudge only ever fires once.
 *
 * Auth — the same two secrets as /api/reminders, so nothing new
 * needs setting in Vercel:
 *  - REMINDER_SECRET, carried as the `secret` query param or the
 *    `x-reminder-secret` header (for calling the URL by hand), or
 *  - Vercel's automatic `Authorization: Bearer $CRON_SECRET`
 *    header, sent by the daily cron in vercel.json (CRON_SECRET is
 *    auto-provisioned by Vercel when a cron exists).
 * With neither secret set, the route refuses (503) — it never
 * runs unguarded.
 *
 * Cron: vercel.json runs this daily at 07:30 UTC ("30 7 * * *").
 * Vercel crons run on UTC, and the Hobby plan allows two cron jobs
 * — this is the second, alongside the 07:00 lesson reminders.
 *
 * Idempotency: an expired trial is marked 'expired', so a later
 * run never picks it up again; a nudge is only sent when no
 * 'trial_ending' notification exists yet for that pupil.
 */
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { createNotification } from "@/lib/notify";
import { fmtDayYear } from "@/lib/booking";
import { PRICING } from "@/lib/pricing";
import {
  expireTrial,
  trialDaysLeft,
  trialNudgeDue,
  type PupilSubscriptionRow,
} from "@/lib/tiers";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const secret = process.env.REMINDER_SECRET;
  const cronSecret = process.env.CRON_SECRET;
  if (!secret && !cronSecret) {
    return NextResponse.json(
      {
        error:
          "Trial sweep is not configured — set REMINDER_SECRET in Vercel env vars (see README Stage 3), then call this URL with ?secret=<redacted> (The daily Vercel cron in vercel.json authenticates with CRON_SECRET instead, auto-provisioned by Vercel.)",
      },
      { status: 503 },
    );
  }
  const url = new URL(req.url);
  const provided =
    url.searchParams.get("secret") ?? req.headers.get("x-reminder-secret") ?? "";
  // Vercel's cron calls carry `Authorization: Bearer $CRON_SECRET`
  // automatically — accept that as well as the manual secret, so
  // the cron never needs a secret in the URL. Either secret being
  // set is enough; an unset one simply does not match.
  const authHeader = req.headers.get("authorization") ?? "";
  const bearer =
    authHeader.startsWith("Bearer ") ? authHeader.slice("Bearer ".length) : "";
  const manualOk = Boolean(secret) && provided !== "" && provided === secret;
  const cronOk = Boolean(cronSecret) && bearer !== "" && bearer === cronSecret;
  if (!manualOk && !cronOk) {
    return NextResponse.json({ error: "Wrong or missing reminder secret." }, { status: 401 });
  }

  const now = new Date();
  const admin = createAdminClient();
  const { data: trials, error } = await admin
    .from("pupil_subscriptions")
    .select("pupil_id, coach_id, status, current_period_end")
    .eq("status", "trial");
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  const rows = (trials ?? []) as PupilSubscriptionRow[];

  let expired = 0;
  let nudged = 0;
  let skipped = 0;
  const errors: string[] = [];
  for (const row of rows) {
    try {
      if (!row.current_period_end) {
        skipped++;
        continue;
      }
      const endsAt = new Date(row.current_period_end);
      if (endsAt.getTime() <= now.getTime()) {
        const result = await expireTrial(admin, row.pupil_id);
        if (!result.ok) {
          errors.push(`${row.pupil_id}: ${result.error ?? "expire failed"}`);
          continue;
        }
        await createNotification({
          coachId: row.coach_id,
          pupilId: row.pupil_id,
          recipientRole: "pupil",
          kind: "trial_ended",
          title: "Your free trial ended",
          body: `Your 30-day free trial of Paid ended on ${fmtDayYear(row.current_period_end)} — you're on the Free plan now. Upgrade to Paid (£${PRICING.pupil.paid.priceMonthlyPence / 100}/month) from your plan page to get it back.`,
        });
        expired++;
        continue;
      }
      if (trialNudgeDue(row, now)) {
        // Nudge once only — skip when one already exists.
        const { data: already } = await admin
          .from("notifications")
          .select("id")
          .eq("pupil_id", row.pupil_id)
          .eq("kind", "trial_ending")
          .limit(1);
        if (already?.length) {
          skipped++;
          continue;
        }
        const days = trialDaysLeft(row, now);
        await createNotification({
          coachId: row.coach_id,
          pupilId: row.pupil_id,
          recipientRole: "pupil",
          kind: "trial_ending",
          title: `Your free trial ends in ${days} day${days === 1 ? "" : "s"}`,
          body: `Your 30-day free trial of Paid ends on ${fmtDayYear(row.current_period_end)}. Upgrade to Paid (£${PRICING.pupil.paid.priceMonthlyPence / 100}/month) from your plan page to keep it — otherwise you drop back to Free.`,
        });
        nudged++;
      } else {
        skipped++;
      }
    } catch (e) {
      errors.push(`${row.pupil_id}: ${e instanceof Error ? e.message : e}`);
    }
  }
  return NextResponse.json({ expired, nudged, skipped, errors });
}
