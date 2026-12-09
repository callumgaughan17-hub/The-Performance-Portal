export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import ShotEntry from "@/app/shot-entry";
import EmptyState from "@/app/empty-state";
import { fetchRoundHoles, fetchRoundShots, type RoundRow, type RoundShotRow } from "@/lib/practice";
import { WebOnly } from "@/app/web-only";

/** Pupil shot entry — add shots to one of your own rounds, hole by hole.
 *  Totals-only rounds only: a round saved hole by hole redirects
 *  to its scorecard, where its shots live inline. */
export default async function PupilRoundShotsPage({
  searchParams,
}: {
  searchParams: { round?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "pupil") redirect("/coach/practice/shots");

  const roundId = Number(searchParams.round ?? "");
  const supabase = createClient();

  const { data: round } =
    Number.isFinite(roundId) && roundId > 0
      ? await supabase.from("rounds").select("*").eq("id", roundId).single()
      : { data: null as RoundRow | null };
  const r = round as RoundRow | null;

  // A pupil only ever sees their own rounds (RLS enforces it too).
  if (!r || r.pupil_id !== session.userId) {
    return (
      <div className="space-y-5">
        <section className="flex items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-bold text-masters-800">Round shots</h1>
          <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
            ← Dashboard
          </Link>
        </section>
        <EmptyState title="Round not found" ctaHref="/pupil/practice" ctaLabel="Back to practice & rounds">
          That round is not one of yours.
        </EmptyState>
      </div>
    );
  }

  // Holed rounds take their shots inline in the scorecard — this
  // page is only the route for totals-only rounds.
  const holes = await fetchRoundHoles(supabase, [r.id]);
  if (holes.length > 0) redirect("/pupil/practice");

  const isPaid = session.profile.pupil_tier === "paid";
  const shots: RoundShotRow[] = await fetchRoundShots(supabase, [r.id]);
  const { data: goals } = await supabase
    .from("targets_goals")
    .select("current_handicap")
    .eq("pupil_id", session.userId)
    .single();
  const handicap = (goals as { current_handicap: number | null } | null)?.current_handicap ?? null;

  if (!isPaid) {
    return (
      <div className="space-y-5">
        <section className="flex items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-bold text-masters-800">Round shots</h1>
          <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
            ← Dashboard
          </Link>
        </section>
        <section className="card box-dark space-y-3">
          <p className="font-display text-xl text-masters-800">
            Shot-by-shot rounds are a Paid feature
          </p>
          <p className="text-sm leading-6 text-slate-600">
            Logging rounds — score vs par, greens, fairways, putts and
            strokes gained — is Paid (£14.99/month). Your Combine score still
            updates on Free.
          </p>
          <WebOnly>
            <Link href="/pupil/plan" className="btn-primary">
              See your plan — upgrade to Paid (£14.99/month)
            </Link>
          </WebOnly>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </div>
      <ShotEntry
        round={r}
        shots={shots}
        pupilId={session.userId}
        backHref="/pupil/practice"
        handicap={handicap}
        viewerId={session.userId}
      />
    </div>
  );
}
