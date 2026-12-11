export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import {
  hasActiveStripeSubscription,
  isTrialActive,
  type PupilSubscriptionRow,
} from "@/lib/tiers";
import {
  COMMISSION_PER_PAYING_PUPIL_PENCE,
  getCommissionHistory,
  isTestAccount,
  monthLabel,
} from "@/lib/commission-history";
import { fmtDayYear } from "@/lib/booking";
import { getSessionProfile } from "@/lib/stage2";
import { createAdminClient } from "@/lib/supabase/server";
import SettingsSection from "@/app/settings-section";
import SectionHeading from "@/app/section-heading";
import { CommissionPaymentActions } from "@/app/owner/commission-history-actions";

/**
 * Owner dashboard — founders only (Callum + Richard).
 *
 * The top sections are a live snapshot, not a ledger: every
 * figure is read from Supabase on each visit, nothing is stored
 * here and nothing moves money. The "Commission history"
 * section below IS a ledger: frozen monthly rows in
 * commission_months (written by the daily trial sweep on the
 * 1st of each month), with a Mark as paid action per
 * coach-month so accounting can track what went out, to whom,
 * and when. Test accounts are excluded from every figure
 * (same "-test@" email pattern as the analytics exclusion in
 * src/app/layout.tsx), so payouts are never worked out on test
 * pupils. Reads use the admin client because a founder needs
 * cross-coach numbers RLS would otherwise block; the page
 * itself is gated on profiles.is_founder, so only founders can
 * reach it at all.
 *
 * Commission rule (£2 per genuinely paying pupil per month, to
 * the pupil's CURRENT coach): a pupil counts only when they
 * have a live Stripe subscription — the same
 * hasActiveStripeSubscription rule the plan page uses (a
 * stripe_subscription_id with status 'active' or 'trialing').
 * That excludes, by construction, the 14-day free trial
 * (status 'trial', no Stripe ids), gifted Paid (status
 * 'gifted', paid_gifted = true, no Stripe ids) and
 * cancelled/expired rows. A pupil who cancelled at period end
 * still counts until the period runs out — they paid for this
 * month. Pupils past due or unpaid do not count.
 */

function gbp(pence: number): string {
  return `£${(pence / 100).toFixed(2)}`;
}

type PupilRow = {
  id: string;
  full_name: string | null;
  email: string | null;
  coach_id: string | null;
  pupil_tier: string | null;
  paid_gifted: boolean | null;
  created_at: string;
};

type CoachRow = {
  id: string;
  full_name: string | null;
  email: string | null;
  created_at: string;
};

type CoachStat = {
  id: string;
  name: string;
  total: number;
  paid: number;
  trial: number;
  free: number;
  newThisMonth: number;
  paying: number;
  commissionPence: number;
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[var(--line)] px-3 py-3">
      <p className="text-2xl font-bold leading-8 text-gold-bright">{value}</p>
      <p className="dash-muted text-xs">{label}</p>
    </div>
  );
}

export default async function OwnerPage() {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (!session.profile.is_founder) redirect("/");

  const admin = createAdminClient();
  const now = new Date();
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );
  const currentMonthLabel = now.toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
  });

  const [{ data: coachRows }, { data: pupilRows }, { data: subRows }, history] =
    await Promise.all([
      admin
        .from("profiles")
        .select("id, full_name, email, created_at")
        .eq("role", "coach")
        .order("full_name"),
      admin
        .from("profiles")
        .select(
          "id, full_name, email, coach_id, pupil_tier, paid_gifted, created_at",
        )
        .eq("role", "pupil")
        .order("created_at", { ascending: false }),
      admin
        .from("pupil_subscriptions")
        .select(
          "pupil_id, coach_id, stripe_subscription_id, status, cancel_at_period_end, current_period_end",
        ),
      // The ledger — error-tolerant: when the commission tables
      // do not exist yet (migration not run), this comes back as
      // { missing: true, rows: [] } and the history section shows
      // its empty state instead of breaking the page.
      getCommissionHistory(admin),
    ]);

  const coaches = ((coachRows ?? []) as CoachRow[]).filter(
    (c) => !isTestAccount(c.email),
  );
  const pupils = ((pupilRows ?? []) as PupilRow[]).filter(
    (p) => !isTestAccount(p.email),
  );
  const subs = new Map<string, PupilSubscriptionRow>();
  for (const s of (subRows ?? []) as PupilSubscriptionRow[]) {
    subs.set(s.pupil_id, s);
  }

  const isNew = (createdAt: string) =>
    new Date(createdAt).getTime() >= monthStart.getTime();
  const isPaying = (p: PupilRow) =>
    hasActiveStripeSubscription(subs.get(p.id) ?? null);
  const isTrial = (p: PupilRow) => isTrialActive(subs.get(p.id) ?? null, now);
  const isPaid = (p: PupilRow) => p.pupil_tier === "paid";

  const totalPupils = pupils.length;
  const newThisMonth = pupils.filter((p) => isNew(p.created_at)).length;
  const paidCount = pupils.filter(isPaid).length;
  const trialCount = pupils.filter(isTrial).length;
  const freeCount = pupils.filter((p) => !isPaid(p)).length;

  const coachIds = new Set(coaches.map((c) => c.id));
  const statsFor = (list: PupilRow[]): Omit<CoachStat, "id" | "name"> => {
    const paying = list.filter(isPaying).length;
    return {
      total: list.length,
      paid: list.filter(isPaid).length,
      trial: list.filter(isTrial).length,
      free: list.filter((p) => !isPaid(p)).length,
      newThisMonth: list.filter((p) => isNew(p.created_at)).length,
      paying,
      commissionPence: paying * COMMISSION_PER_PAYING_PUPIL_PENCE,
    };
  };

  const coachStats: CoachStat[] = coaches
    .map((coach) => ({
      id: coach.id,
      name: coach.full_name ?? coach.email ?? "Coach",
      ...statsFor(pupils.filter((p) => p.coach_id === coach.id)),
    }))
    .sort((a, b) => b.paying - a.paying || a.name.localeCompare(b.name));

  // Pupils whose coach is no longer on the platform (should not
  // happen — every real pupil links to a live coach) still count
  // in the headline totals; surface them rather than dropping
  // them from the table silently.
  const orphaned = pupils.filter(
    (p) => p.coach_id !== null && !coachIds.has(p.coach_id),
  );
  if (orphaned.length > 0) {
    coachStats.push({
      id: "former-coach",
      name: "Former coach (no longer listed)",
      ...statsFor(orphaned),
    });
  }

  const totalCommissionPence = coachStats.reduce(
    (sum, r) => sum + r.commissionPence,
    0,
  );
  const totalPaying = coachStats.reduce((sum, r) => sum + r.paying, 0);

  // Commission history (the ledger) — totals for accounting.
  const historyRows = history.rows;
  const historyOwedPence = historyRows.reduce(
    (sum, r) => sum + r.commissionPence,
    0,
  );
  const historyPaidPence = historyRows
    .filter((r) => r.status === "paid")
    .reduce((sum, r) => sum + r.commissionPence, 0);
  const historyOutstandingPence = historyOwedPence - historyPaidPence;

  const standalone = pupils.filter((p) => p.coach_id === null);
  const standaloneStats = statsFor(standalone);

  return (
    <div className="mx-auto w-full max-w-[600px] space-y-5 lg:max-w-5xl xl:max-w-6xl">
      <SectionHeading>Owner dashboard</SectionHeading>
      <p className="text-sm leading-6 text-slate-600">
        Founders only — live sign-ups and coach payouts for the
        whole platform. Test accounts are excluded from every
        figure on this page.
      </p>

      <SettingsSection
        title="Sign-ups"
        summary={`${totalPupils} pupils · ${paidCount} Paid`}
        defaultOpen
        id="sign-ups"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Stat label="Total pupils (all time)" value={String(totalPupils)} />
          <Stat label="New this month" value={String(newThisMonth)} />
          <Stat label="Coaches" value={String(coaches.length)} />
          <Stat label="Paid now" value={String(paidCount)} />
          <Stat label="On free trial" value={String(trialCount)} />
          <Stat label="Free" value={String(freeCount)} />
        </div>
        <p className="dash-muted text-sm">
          {totalPaying} pupil{totalPaying === 1 ? "" : "s"} paying through
          Stripe right now.
        </p>
      </SettingsSection>

      <SettingsSection
        title="Pupils by coach"
        summary={`${gbp(totalCommissionPence)} owed this month`}
        defaultOpen
        id="by-coach"
      >
        {coachStats.length === 0 ? (
          <p className="dash-muted text-sm">No coaches yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-sm">
              <thead>
                <tr className="dash-muted text-left text-xs uppercase tracking-wide">
                  <th scope="col" className="py-2 pr-2 font-semibold">
                    Coach
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-semibold">
                    Pupils
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-semibold">
                    Paid
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-semibold">
                    Trial
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-semibold">
                    Free
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-semibold">
                    New
                  </th>
                  <th scope="col" className="py-2 pl-2 text-right font-semibold">
                    Owed
                  </th>
                </tr>
              </thead>
              <tbody>
                {coachStats.map((r) => (
                  <tr
                    key={r.id}
                    className="border-t border-[var(--line)]"
                  >
                    <td className="py-2.5 pr-2 font-semibold">{r.name}</td>
                    <td className="px-2 py-2.5 text-right">{r.total}</td>
                    <td className="px-2 py-2.5 text-right">{r.paid}</td>
                    <td className="px-2 py-2.5 text-right">{r.trial}</td>
                    <td className="px-2 py-2.5 text-right">{r.free}</td>
                    <td className="px-2 py-2.5 text-right">{r.newThisMonth}</td>
                    <td className="py-2.5 pl-2 text-right font-semibold text-gold-bright">
                      {gbp(r.commissionPence)}
                    </td>
                  </tr>
                ))}
                <tr className="border-t border-[var(--line)] font-semibold">
                  <td className="py-2.5 pr-2">All coaches</td>
                  <td className="px-2 py-2.5 text-right">{totalPupils - standalone.length}</td>
                  <td className="px-2 py-2.5 text-right">
                    {paidCount - standalone.filter(isPaid).length}
                  </td>
                  <td className="px-2 py-2.5 text-right">
                    {trialCount - standalone.filter(isTrial).length}
                  </td>
                  <td className="px-2 py-2.5 text-right">
                    {freeCount - standalone.filter((p) => !isPaid(p)).length}
                  </td>
                  <td className="px-2 py-2.5 text-right">
                    {newThisMonth - standalone.filter((p) => isNew(p.created_at)).length}
                  </td>
                  <td className="py-2.5 pl-2 text-right text-gold-bright">
                    {gbp(totalCommissionPence)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        <p className="dash-muted text-sm">
          Commission is £2 a month for each pupil paying through
          Stripe, to the pupil&apos;s current coach. Pupils on the
          free trial, gifted Paid and cancelled subscriptions earn
          nothing. This is a snapshot for {currentMonthLabel} — it tracks
          what is owed, it does not pay anyone.
        </p>
      </SettingsSection>

      <SettingsSection
        title="Commission history"
        summary={
          historyRows.length === 0
            ? "No months yet"
            : `${gbp(historyOutstandingPence)} outstanding`
        }
        defaultOpen
        id="commission-history"
      >
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Total owed (all months)" value={gbp(historyOwedPence)} />
          <Stat label="Total paid out" value={gbp(historyPaidPence)} />
          <Stat label="Still outstanding" value={gbp(historyOutstandingPence)} />
        </div>
        {history.missing ? (
          <p className="dash-muted text-sm">
            Commission history isn&apos;t set up yet — the migration
            needs running in Supabase first. Once it is, each
            month is snapshotted on the 1st of the following month
            and appears here.
          </p>
        ) : historyRows.length === 0 ? (
          <p className="dash-muted text-sm">
            No commission months recorded yet. The first snapshot
            runs on 1 January 2027 for December 2026 — nothing is
            owed yet, because no pupil pays through Stripe.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-sm">
              <thead>
                <tr className="dash-muted text-left text-xs uppercase tracking-wide">
                  <th scope="col" className="py-2 pr-2 font-semibold">
                    Month
                  </th>
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Coach
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-semibold">
                    Paying
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-semibold">
                    Owed
                  </th>
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Paid
                  </th>
                  <th scope="col" className="py-2 pl-2 font-semibold">
                    Payment
                  </th>
                </tr>
              </thead>
              <tbody>
                {historyRows.map((r) => (
                  <tr
                    key={`${r.month}-${r.coachId}`}
                    className="border-t border-[var(--line)] align-top"
                  >
                    <td className="py-2.5 pr-2 font-semibold">{monthLabel(r.month)}</td>
                    <td className="px-2 py-2.5">
                      <span className="font-semibold">{r.coachName}</span>
                      {r.pupilNames.length > 0 ? (
                        <details className="dash-muted text-xs">
                          <summary className="cursor-pointer underline">
                            {r.pupilNames.length} pupil{r.pupilNames.length === 1 ? "" : "s"} counted
                          </summary>
                          <span>{r.pupilNames.join(", ")}</span>
                        </details>
                      ) : null}
                    </td>
                    <td className="px-2 py-2.5 text-right">{r.payingPupilCount}</td>
                    <td className="px-2 py-2.5 text-right font-semibold text-gold-bright">
                      {gbp(r.commissionPence)}
                    </td>
                    <td className="px-2 py-2.5">
                      {r.status === "paid" ? "Paid" : "Owed"}
                    </td>
                    <td className="px-2 py-2.5 text-xs">
                      {r.status === "paid" && r.paidAt ? (
                        <>
                          {fmtDayYear(r.paidAt)}
                          {r.paymentReference ? (
                            <span className="dash-muted block">
                              Ref: {r.paymentReference}
                            </span>
                          ) : null}
                        </>
                      ) : (
                        <span className="dash-muted">—</span>
                      )}
                    </td>
                    <td className="py-2.5 pl-2">
                      <CommissionPaymentActions
                        month={r.month}
                        coachId={r.coachId}
                        status={r.status}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="dash-muted text-sm">
          Each month is frozen on the 1st of the following month —
          later cancellations never rewrite it — and shows the
          pupils who counted. Mark a month as paid once the coach
          has been paid (by bank transfer, for example), with the
          payment reference for the books. Marking paid moves no
          money; it records what went out, to whom, and when.
        </p>
      </SettingsSection>

      <SettingsSection
        title="Standalone pupils (no coach)"
        summary={`${standalone.length} pupil${standalone.length === 1 ? "" : "s"}`}
        id="standalone"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Stat label="Total" value={String(standalone.length)} />
          <Stat label="Paid" value={String(standaloneStats.paid)} />
          <Stat label="On free trial" value={String(standaloneStats.trial)} />
          <Stat label="Free" value={String(standaloneStats.free)} />
          <Stat label="Paying through Stripe" value={String(standaloneStats.paying)} />
        </div>
        <p className="dash-muted text-sm">
          They pay TPP directly and earn no coach commission — the
          £2 stays with the company.
        </p>
        {standalone.length > 0 ? (
          <ul className="space-y-2">
            {standalone.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-xl bg-slate-50 px-3 py-2 text-sm"
              >
                <span className="min-w-0">
                  <span className="font-medium">
                    {p.full_name ?? "No name given"}
                  </span>{" "}
                  <span className="break-all text-slate-500">{p.email}</span>
                </span>
                <span className="shrink-0 text-slate-500">
                  {isPaid(p)
                    ? isTrial(p)
                      ? "Paid · trial"
                      : "Paid"
                    : "Free"}
                  {" · joined "}
                  {new Date(p.created_at).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dash-muted text-sm">No standalone pupils yet.</p>
        )}
      </SettingsSection>
    </div>
  );
}
