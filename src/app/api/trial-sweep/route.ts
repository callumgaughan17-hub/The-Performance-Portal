/**
 * 14-day free trial sweep — ends expired trials, nudges trials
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
 * Coach billing (2026-12-08) — the same route also sweeps
 * coach_subscriptions rows with status 'trial' or 'grace':
 *  - trial ended: moves the coach to grace (status 'grace',
 *    current_period_end = now + 7 days) and sends a
 *    'coach_trial_ended' notification — full access continues;
 *  - trial ending within PRICING.coach.trial.nudgeDaysBeforeEnd
 *    (3 days): sends a 'coach_trial_ending' notification once;
 *  - grace ended: freezes the coach (status 'expired') and sends
 *    a 'coach_readonly' notification — read-only until they
 *    resubscribe, nothing deleted;
 *  - grace ending within PRICING.coach.grace.nudgeDaysBeforeEnd
 *    (3 days): sends a 'coach_grace_ending' notification once.
 * Founders never have a coach_subscriptions row (the trial starter
 * refuses them), but a founder row is skipped defensively anyway.
 *
 * Commission history (2026-12-09) — on the 1st of each month the
 * same route also snapshots the previous month's commission into
 * commission_months (one frozen row per coach with at least one
 * paying pupil, plus the pupils who counted, in
 * commission_month_pupils). The snapshot is idempotent — a
 * (month, coach) already recorded is skipped — and frozen: later
 * cancellations never rewrite it. ?dry_run=1 (same secret) only
 * computes a month (?month=YYYY-MM, default the previous month)
 * and reports what WOULD be recorded, writing nothing at all —
 * the trial and coach sweeps are skipped too in dry-run mode.
 * The snapshot reports `skipped: true` when the commission
 * tables do not exist yet (migration not run) instead of failing.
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
import {
  coachGraceDaysLeft,
  coachGraceNudgeDue,
  coachPriceLabel,
  coachTrialDaysLeft,
  coachTrialNudgeDue,
  expireCoachGrace,
  expireCoachTrial,
  type CoachSubscriptionRow,
} from "@/lib/coach-billing";
import {
  previousMonthKey,
  snapshotCommissionMonth,
} from "@/lib/commission-history";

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

  // Dry run (?dry_run=1, same secret): compute a commission
  // month and report what WOULD be recorded — writing nothing
  // at all, including no trial/coach sweep work. ?month=YYYY-MM
  // picks the month (default: the previous month).
  if (url.searchParams.get("dry_run") === "1") {
    const monthParam = url.searchParams.get("month") ?? previousMonthKey(now);
    if (!/^\d{4}-\d{2}$/.test(monthParam)) {
      return NextResponse.json({ error: "month must be YYYY-MM." }, { status: 400 });
    }
    const dry = await snapshotCommissionMonth(admin, monthParam, { dryRun: true });
    return NextResponse.json({ dryRun: true, commission: dry });
  }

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
          body: `Your 14-day free trial of Paid ended on ${fmtDayYear(row.current_period_end)} — you're on the Free plan now. Upgrade to Paid (£${PRICING.pupil.paid.priceMonthlyPence / 100}/month) from your plan page to get it back.`,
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
          body: `Your 14-day free trial of Paid ends on ${fmtDayYear(row.current_period_end)}. Upgrade to Paid (£${PRICING.pupil.paid.priceMonthlyPence / 100}/month) from your plan page to keep it — otherwise you drop back to Free.`,
        });
        nudged++;
      } else {
        skipped++;
      }
    } catch (e) {
      errors.push(`${row.pupil_id}: ${e instanceof Error ? e.message : e}`);
    }
  }
  // Coach billing — same trigger, same day: trial → grace →
  // frozen, with the coach nudges. A coach failure never hides
  // the pupil counts above (they are already tallied).
  const coachResult = await sweepCoachSubscriptions(admin, now);
  // Commission history — on the 1st of each month, snapshot the
  // month just ended. Frozen and idempotent (see lib). A missing
  // commission table reports skipped, never fails the sweep.
  let commissionResult = null as
    | Awaited<ReturnType<typeof snapshotCommissionMonth>>
    | null;
  if (now.getUTCDate() === 1) {
    commissionResult = await snapshotCommissionMonth(
      admin,
      previousMonthKey(now),
    );
  }
  return NextResponse.json({ expired, nudged, skipped, errors, coach: coachResult, commission: commissionResult });
}

async function sweepCoachSubscriptions(
  admin: ReturnType<typeof createAdminClient>,
  now: Date,
): Promise<{
  graceStarted: number;
  frozen: number;
  nudged: number;
  skipped: number;
  errors: string[];
}> {
  const result = { graceStarted: 0, frozen: 0, nudged: 0, skipped: 0, errors: [] as string[] };
  const { data: rows, error } = await admin
    .from("coach_subscriptions")
    .select("coach_id, status, current_period_end")
    .in("status", ["trial", "grace"]);
  if (error) {
    // Table not there yet (coach-billing SQL not run) — the pupil
    // sweep above already ran; report the coach pass as skipped.
    result.errors.push(`coach subscriptions read failed: ${error.message}`);
    return result;
  }
  const subs = (rows ?? []) as CoachSubscriptionRow[];
  if (!subs.length) return result;
  // Founders never have a row — skip any defensively anyway.
  const { data: founders } = await admin
    .from("profiles")
    .select("id")
    .in("id", subs.map((s) => s.coach_id))
    .eq("is_founder", true);
  const founderIds = new Set((founders ?? []).map((f: { id: string }) => f.id));
  for (const row of subs) {
    try {
      if (founderIds.has(row.coach_id)) {
        result.skipped++;
        continue;
      }
      if (!row.current_period_end) {
        result.skipped++;
        continue;
      }
      const endsAt = new Date(row.current_period_end);
      if (row.status === "trial") {
        if (endsAt.getTime() <= now.getTime()) {
          const moved = await expireCoachTrial(admin, row.coach_id);
          if (!moved.ok) {
            result.errors.push(`${row.coach_id}: ${moved.error ?? "grace failed"}`);
            continue;
          }
          await createNotification({
            coachId: row.coach_id,
            pupilId: null,
            recipientRole: "coach",
            kind: "coach_trial_ended",
            title: "Your free trial ended — 7 days of grace",
            body: `Your 14-day free trial of the coach plan ended on ${fmtDayYear(row.current_period_end)}. You have 7 days of grace with full access — subscribe (${coachPriceLabel()}) from Settings → Billing before grace runs out, or your account turns read-only.`,
          });
          result.graceStarted++;
          continue;
        }
        if (coachTrialNudgeDue(row, now)) {
          // Nudge once only — skip when one already exists.
          const { data: already } = await admin
            .from("notifications")
            .select("id")
            .eq("coach_id", row.coach_id)
            .eq("kind", "coach_trial_ending")
            .limit(1);
          if (already?.length) {
            result.skipped++;
            continue;
          }
          const days = coachTrialDaysLeft(row, now);
          await createNotification({
            coachId: row.coach_id,
            pupilId: null,
            recipientRole: "coach",
            kind: "coach_trial_ending",
            title: `Your free trial ends in ${days} day${days === 1 ? "" : "s"}`,
            body: `Your 14-day free trial of the coach plan ends on ${fmtDayYear(row.current_period_end)}. Subscribe (${coachPriceLabel()}) from Settings → Billing to keep coaching — otherwise you get 7 days of grace, then your account turns read-only.`,
          });
          result.nudged++;
        } else {
          result.skipped++;
        }
        continue;
      }
      // status 'grace'
      if (endsAt.getTime() <= now.getTime()) {
        const moved = await expireCoachGrace(admin, row.coach_id);
        if (!moved.ok) {
          result.errors.push(`${row.coach_id}: ${moved.error ?? "freeze failed"}`);
          continue;
        }
        await createNotification({
          coachId: row.coach_id,
          pupilId: null,
          recipientRole: "coach",
          kind: "coach_readonly",
          title: "Your account is now read-only",
          body: `Your 7 days of grace ended on ${fmtDayYear(row.current_period_end)} — your account is now read-only. You can still see your pupils, lessons and history, but you can't book lessons, set drills, send feedback or messages, or take on new pupils. Nothing has been deleted — subscribe (${coachPriceLabel()}) from Settings → Billing and everything comes straight back.`,
        });
        result.frozen++;
        continue;
      }
      if (coachGraceNudgeDue(row, now)) {
        // Nudge once only — skip when one already exists.
        const { data: already } = await admin
          .from("notifications")
          .select("id")
          .eq("coach_id", row.coach_id)
          .eq("kind", "coach_grace_ending")
          .limit(1);
        if (already?.length) {
          result.skipped++;
          continue;
        }
        const days = coachGraceDaysLeft(row, now);
        await createNotification({
          coachId: row.coach_id,
          pupilId: null,
          recipientRole: "coach",
          kind: "coach_grace_ending",
          title: `Your grace period ends in ${days} day${days === 1 ? "" : "s"}`,
          body: `Your grace period ends on ${fmtDayYear(row.current_period_end)}. Subscribe (${coachPriceLabel()}) from Settings → Billing before then, or your account turns read-only. Nothing is deleted either way.`,
        });
        result.nudged++;
      } else {
        result.skipped++;
      }
    } catch (e) {
      result.errors.push(`${row.coach_id}: ${e instanceof Error ? e.message : e}`);
    }
  }
  return result;
}
