export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { confirmReferral } from "@/app/actions-stage7";
import { SubmitButton } from "@/app/submit-button";
import RewardCard from "@/app/reward-card";
import SettingsSection from "@/app/settings-section";
import {
  fmtHcp,
  getCoachReferralsSafe,
  getCoachRewardsSafe,
  isRewardExpired,
  weekMondayIso,
} from "@/lib/rewards";

/** Coach Rewards — approve vouchers, confirm referrals, and see
 * who is close to earning. Ported from the Muse prototype's
 * RewardsHub (coach side): same "Waiting for your approval",
 * "Close to earning", "Referrals to confirm", "Active rewards"
 * and "Used & past rewards" sections. Error-tolerant: if
 * schema-stage7.sql has not been run yet the lists are empty and
 * a setup note shows instead of breaking. */
export default async function CoachRewardsPage() {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/rewards");

  const supabase = createClient();
  const { data: pupils } = await supabase
    .from("profiles")
    .select("id, full_name, email, pupil_tier")
    .eq("coach_id", session.userId)
    .eq("role", "pupil")
    .order("created_at", { ascending: true });
  const list = pupils ?? [];
  const pupilIds = list.map((p) => p.id);
  const pupilName = (id: string) =>
    list.find((p) => p.id === id)?.full_name ??
    list.find((p) => p.id === id)?.email ??
    "Pupil";

  const rewards = await getCoachRewardsSafe(supabase, pupilIds);
  const referrals = await getCoachReferralsSafe(supabase, pupilIds);
  const { data: assignments } = pupilIds.length
    ? await supabase
        .from("drill_assignments")
        .select("pupil_id, completed, created_at")
        .in("pupil_id", pupilIds)
    : { data: [] as { pupil_id: string; completed: boolean; created_at?: string | null }[] };
  // "This week" is the real current week (Mon–Sun, by created_at) —
  // the same set the dashboard, drills page and pupil pages read.
  // The old query read week_label = "This week" (a literal that
  // never rotates), so a drill set last Sunday still counted as
  // this week's — and a coffee could be issued while a later
  // assignment was still undone, which is how the page showed
  // "one drill left" and "all drills done" at the same time.
  const monday = weekMondayIso();
  const { data: goals } = pupilIds.length
    ? await supabase
        .from("targets_goals")
        .select("pupil_id, current_handicap, goal_handicap")
        .in("pupil_id", pupilIds)
    : {
        data: [] as {
          pupil_id: string;
          current_handicap: number | null;
          goal_handicap: number | null;
        }[],
      };
  // Setup probe: a real error here means schema-stage7.sql has not
  // been run yet (the rewards table does not exist).
  const { error: rewardsProbeError } = await supabase
    .from("rewards")
    .select("id", { count: "exact", head: true });
  const rewardsNotSetUp = rewardsProbeError != null;

  const pending = rewards.filter((r) => r.status === "pending" && !isRewardExpired(r));
  const available = rewards.filter((r) => r.status === "available" && !isRewardExpired(r));
  const usedOrExpired = rewards.filter((r) => r.status === "used" || isRewardExpired(r));
  const referralsToConfirm = referrals.filter((r) => r.status === "pending");
  // "All referrals" shows confirmed referrals only — pending ones
  // live only in "Referrals to confirm" above, not in both places.
  const confirmedReferrals = referrals.filter((r) => r.status !== "pending");

  // Close to earning (prototype rule): Paid pupils only, one drill
  // left this week, or within two shots of their goal handicap.
  const closeList = list
    .filter((p) => p.pupil_tier === "paid")
    .map((p) => {
      const assigns = (assignments ?? []).filter(
        (a) => a.pupil_id === p.id && ((a.created_at ?? "") as string).slice(0, 10) >= monday,
      );
      const done = assigns.filter((a) => a.completed).length;
      const g = (goals ?? []).find((x) => x.pupil_id === p.id);
      const shotsLeft =
        g?.current_handicap != null && g?.goal_handicap != null
          ? Number(g.current_handicap) - Number(g.goal_handicap)
          : null;
      return {
        pupil: p,
        drillsLeft: assigns.length - done,
        drillsTotal: assigns.length,
        shotsLeft,
        goalHcp: g?.goal_handicap != null ? Number(g.goal_handicap) : null,
      };
    })
    .filter(
      (x) =>
        (x.drillsTotal > 0 && x.drillsLeft === 1) ||
        (x.shotsLeft != null && x.shotsLeft <= 2),
    );

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Rewards</h1>
          <p className="text-sm text-slate-500">
            Goal discounts, weekly-practice coffees, referral rewards and Most Improved
            vouchers for your pupils. Rewards are earned automatically — you approve them,
            and pupils use the codes.
          </p>
        </div>
        <Link href="/coach" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      {rewardsNotSetUp ? (
        <section className="card">
          <p className="text-sm text-slate-600">
            Rewards are not set up yet — run supabase/schema-stage7.sql in
            Supabase (SQL Editor, after schema-stage2.sql). Until then,
            no vouchers can be earned or approved.
          </p>
        </section>
      ) : null}

      {pending.length > 0 ? (
        <SettingsSection
          title="Waiting for your approval"
          summary={`${pending.length}`}
          defaultOpen
          contentClassName="space-y-3 pt-3"
        >
          <div className="space-y-3">
            {pending.map((r) => (
              <RewardCard key={r.id} reward={r} pupilName={pupilName(r.pupil_id)} role="coach" />
            ))}
          </div>
        </SettingsSection>
      ) : null}

      <SettingsSection
        title="Close to earning"
        summary={closeList.length > 0 ? `${closeList.length}` : undefined}
        defaultOpen
        contentClassName="space-y-3 pt-3"
      >
        {closeList.length === 0 ? (
          <p className="card text-sm leading-6 text-slate-500">
            Nobody is on the brink right now — pupils appear here when they&apos;re one drill
            from a free coffee or within two shots of their goal handicap.
          </p>
        ) : (
          <ul className="space-y-2">
            {closeList.map((x) => (
              <li key={x.pupil.id} className="card text-sm leading-6 text-slate-800">
                <span className="font-semibold">
                  {x.pupil.full_name ?? x.pupil.email}
                </span>
                {x.drillsTotal > 0 && x.drillsLeft === 1 ? (
                  <span className="block text-slate-500">
                    ✓ One drill left this week — a free coffee is one tick away.
                  </span>
                ) : null}
                {x.shotsLeft != null && x.shotsLeft <= 0 ? (
                  <span className="block text-slate-500">
                    ★ Goal handicap reached
                    {x.goalHcp != null ? ` (${fmtHcp(x.goalHcp)})` : ""} — the 15% discount
                    reward is earned.
                  </span>
                ) : x.shotsLeft != null && x.shotsLeft <= 2 ? (
                  <span className="block text-slate-500">
                    ★ {x.shotsLeft} shot{x.shotsLeft === 1 ? "" : "s"} from their goal handicap
                    {x.goalHcp != null ? ` of ${fmtHcp(x.goalHcp)}` : ""}.
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </SettingsSection>

      {referralsToConfirm.length > 0 ? (
        <SettingsSection
          title="Referrals to confirm"
          summary={`${referralsToConfirm.length}`}
          contentClassName="space-y-3 pt-3"
        >
          <ul className="space-y-2">
            {referralsToConfirm.map((r) => (
              <li key={r.id} className="card text-sm leading-6 text-slate-800">
                <span className="font-semibold">{pupilName(r.referrer_pupil_id)}</span>
                {" referred "}
                <span className="font-semibold">{r.referred_name || "a player"}</span>
                <form
                  action={async (fd: FormData) => {
                    "use server";
                    await confirmReferral(fd);
                  }}
                  className="mt-2"
                >
                  <input type="hidden" name="referral_id" value={r.id} />
                  <SubmitButton className="btn-primary w-auto px-4 py-2" pendingLabel="Confirming…">
                    Confirm — issue their 10% reward
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
          <p className="text-sm leading-6 text-slate-500">
            Confirming a referral marks it successful and issues the referrer&apos;s 10% off
            next package reward straight away.
          </p>
        </SettingsSection>
      ) : null}

      <SettingsSection
        title="Active rewards"
        summary={`${available.length}`}
        contentClassName="space-y-3 pt-3"
      >
        {available.length === 0 ? (
          <p className="card text-sm leading-6 text-slate-500">
            No active rewards right now. Approved rewards appear here until a pupil uses them.
          </p>
        ) : (
          <div className="space-y-3">
            {available.map((r) => (
              <RewardCard key={r.id} reward={r} pupilName={pupilName(r.pupil_id)} role="coach" />
            ))}
          </div>
        )}
      </SettingsSection>

      {confirmedReferrals.length > 0 ? (
        <SettingsSection
          title="All referrals"
          summary={`${confirmedReferrals.length}`}
          contentClassName="space-y-3 pt-3"
        >
          <ul className="space-y-2">
            {confirmedReferrals.map((r) => (
              <li key={r.id} className="card text-sm leading-6 text-slate-800">
                <span className="font-semibold">{pupilName(r.referrer_pupil_id)}</span>
                {" referred "}
                <span className="font-semibold">{r.referred_name || "a player"}</span>
                {" — "}
                {r.status === "confirmed" ? (
                  <span className="font-semibold text-green-700">Joined ✓</span>
                ) : (
                  <span className="text-amber-700">Waiting to confirm</span>
                )}
              </li>
            ))}
          </ul>
        </SettingsSection>
      ) : null}

      {usedOrExpired.length > 0 ? (
        <SettingsSection
          title="Used &amp; past rewards"
          summary={`${usedOrExpired.length}`}
          contentClassName="space-y-3 pt-3"
        >
          <div className="space-y-3">
            {usedOrExpired.map((r) => (
              <RewardCard key={r.id} reward={r} pupilName={pupilName(r.pupil_id)} role="coach" />
            ))}
          </div>
        </SettingsSection>
      ) : null}
    </div>
  );
}
