export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionProfile } from "@/lib/stage2";
import { PRICING } from "@/lib/pricing";
import { isTrialActive, trialDaysLeft } from "@/lib/tiers";
import { getPlanView } from "@/app/actions-stage9";
import { visiblePackages } from "@/app/actions-stage3";
import { fmtDayYear, fmtPence } from "@/lib/booking";
import { CancelButton, UpgradeButton } from "@/app/pupil/plan/plan-actions";
import SettingsSection from "@/app/settings-section";
import { WebOnly } from "@/app/web-only";

/**
 * Stage 9 — pupil plan page: tier, what it unlocks, subscription
 * status, upgrade (Stripe Checkout, test mode) or cancel. The
 * dashboard's "Your plan" section links here.
 */
export default async function PupilPlanPage({
  searchParams,
}: {
  searchParams?: { upgrade?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "pupil") redirect("/coach");

  const plan = await getPlanView();
  if (!plan) redirect("/sign-in");

  const paidPrice = `£${PRICING.pupil.paid.priceMonthlyPence / 100}`;
  const isPaid = plan.tier === "paid";
  const stripeSub =
    plan.subscription && plan.subscription.stripe_subscription_id
      ? plan.subscription
      : null;
  const cancelsOn = stripeSub?.cancel_at_period_end
    ? (stripeSub.current_period_end ?? null)
    : null;
  // Free trial of Paid (launch offer): the subscription row carries
  // it (status 'trial', current_period_end = the end date).
  const trial = isTrialActive(plan.subscription) ? plan.subscription : null;
  const trialDays = trial ? trialDaysLeft(trial) : 0;
  const trialEnded = plan.subscription?.status === "expired";
  // Lesson packages are priced per coach — the same live list
  // Bookings buys from. A pupil with no coach, or a coach with no
  // packages yet, gets a neutral line with no prices at all.
  const packages = session.profile.coach_id
    ? await visiblePackages(session.profile.coach_id).catch(() => [])
    : [];

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Your plan</h1>
          <p className="text-sm text-slate-500">
            Free or Paid — what you get, and what it costs.
          </p>
        </div>
        <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      {searchParams?.upgrade === "success" ? (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          Payment confirmed — welcome to Paid. If this page still says
          Free, give it a moment and refresh: Stripe confirms the
          subscription in the background.
        </p>
      ) : null}
      {searchParams?.upgrade === "cancelled" ? (
        <p className="rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-700">
          Checkout cancelled — nothing was charged, and you are still on
          the Free plan.
        </p>
      ) : null}

      <SettingsSection
        title="Your tier"
        summary={
          <span className={`badge ${isPaid ? "badge-paid" : "badge-free"}`}>
            {isPaid
              ? trial
                ? "Paid — free trial"
                : `Paid — ${paidPrice}/month`
              : "Free"}
          </span>
        }
        defaultOpen
      >
        <h2 className="font-display text-xl text-masters-800">
          {isPaid ? "Paid" : "Free"}
        </h2>

        {isPaid ? (
          <div className="space-y-2 text-sm text-slate-600">
            {trial ? (
              <p>
                <strong>Free trial</strong> — your first 14 days of Paid,
                free. It ends{" "}
                <strong>{trial.current_period_end ? fmtDayYear(trial.current_period_end) : ""}</strong>
                {trialDays === 1
                  ? " (tomorrow)"
                  : trialDays > 0
                    ? ` (${trialDays} days left)`
                    : ""}
                . No card was taken. Upgrade now to keep Paid after
                your trial, or you drop back to Free.
              </p>
            ) : null}
            {plan.gifted ? (
              <p>
                <strong>Gifted by your coach</strong> — free to you, for as
                long as your coach keeps the gift on. There is no
                subscription to cancel.
              </p>
            ) : stripeSub ? (
              <p>
                <strong>
                  {stripeSub.status === "active" ? "Active" : stripeSub.status}
                </strong>{" "}
                — {paidPrice}/month, paid by you through Stripe (test
                mode — no real money moves).
                {cancelsOn ? (
                  <>
                    {" "}
                    Cancels on{" "}
                    <strong>{fmtDayYear(cancelsOn)}</strong> — you keep
                    Paid until then.
                  </>
                ) : stripeSub.current_period_end ? (
                  <>
                    {" "}
                    Next payment{" "}
                    <strong>{fmtDayYear(stripeSub.current_period_end)}</strong>.
                  </>
                ) : null}
              </p>
            ) : (
              <p>
                {trial
                  ? "Paid — free trial, no payment taken."
                  : `Paid — ${paidPrice}/month.`}
              </p>
            )}
            <p>
              Video check-ins: <strong>{plan.checkinsUsed} of {plan.checkinLimit} used</strong>{" "}
              since your last booked lesson
              {plan.checkinsFull
                ? " — this block is full, the next 3 open up after your next lesson."
                : ` — ${plan.checkinsRemaining} left until your next lesson.`}
            </p>
          </div>
        ) : (
          <div className="space-y-2 text-sm text-slate-600">
            {trialEnded ? (
              <p>
                Your free trial ended on{" "}
                <strong>
                  {plan.subscription?.current_period_end
                    ? fmtDayYear(plan.subscription.current_period_end)
                    : ""}
                </strong>{" "}
                — you&apos;re on Free now. Upgrade anytime to get Paid
                back.
              </p>
            ) : null}
            <p>
              Free covers lesson swings, the 5 basic drills, your latest
              Combine score, reading your coach&apos;s messages, basic
              practice logging and referral rewards. Paid (
              {paidPrice}/month, paid by you) opens the rest.
            </p>
          </div>
        )}

      </SettingsSection>

      {!session.profile.coach_id ? (
        <p className="text-sm text-slate-600">
          No coach yet — lessons, swing feedback, messaging and
          coach-set drills unlock when you join a coach with an invite
          code.
        </p>
      ) : null}

      {!isPaid || trial ? (
        <WebOnly>
          <div className="space-y-2">
            <UpgradeButton
              label={
                trial
                  ? `Keep Paid after your trial — ${paidPrice}/month`
                  : `Upgrade to Paid — ${paidPrice}/month`
              }
            />
            <p className="text-xs text-slate-500">
              Stripe Checkout in test mode — pay with test card
              4242 4242 4242 4242 (any future date, any CVC). No real
              money moves. Cancel any time from this page; you stay
              Paid until the end of the month you paid for.
            </p>
          </div>
        </WebOnly>
      ) : stripeSub && !plan.gifted ? (
        <div>
          <CancelButton cancelsOn={cancelsOn} />
          <p className="mt-2 text-xs text-slate-500">
            Cancelling stops the next payment. You stay on Paid until
            the end of the month already paid for.
          </p>
        </div>
      ) : null}

      <SettingsSection title="What's included" summary="Paid unlocks 7 things">
        <ul className="space-y-1 text-sm text-slate-600">
          <li>✓ Lesson swings + coach feedback — Free and Paid</li>
          <li>✓ 5 basic drills — Free and Paid</li>
          <li>{isPaid ? "✓" : "·"} 3 video check-ins between lessons — Paid</li>
          <li>{isPaid ? "✓" : "·"} Full drill library — Paid</li>
          <li>{isPaid ? "✓" : "·"} Full Combine history + Strokes Gained-style view — Paid</li>
          <li>{isPaid ? "✓" : "·"} Messaging your coach — Paid (Free can read)</li>
          <li>{isPaid ? "✓" : "·"} Practice streaks + history, on-course rounds — Paid</li>
          <li>{isPaid ? "✓" : "·"} Video tools: drawing, slow-mo, side-by-side — Paid</li>
          <li>{isPaid ? "✓" : "·"} Goal + coffee + leaderboard Rewards — Paid</li>
          <li>✓ Referral rewards — Free and Paid</li>
        </ul>
      </SettingsSection>

      <SettingsSection title="Lesson packages are separate">
        <p className="text-sm text-slate-600">
          Paid is your plan (£14.99/month). Lesson credits are bought
          separately as packages
          {packages.length > 0 ? (
            <>
              {" "}(
              {packages.map((p) => `${p.name} ${fmtPence(p.price_pence)}`).join(", ")})
            </>
          ) : null}{" "}
          from{" "}
          <Link href="/pupil/bookings" className="font-semibold text-masters-700 underline">
            Bookings
          </Link>
          .
        </p>
      </SettingsSection>
    </div>
  );
}
