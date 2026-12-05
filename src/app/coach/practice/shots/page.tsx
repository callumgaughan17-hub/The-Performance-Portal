export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import ShotEntry from "@/app/shot-entry";
import EmptyState from "@/app/empty-state";
import { fetchRoundHoles, fetchRoundShots, type RoundRow, type RoundShotRow } from "@/lib/practice";

/** Coach shot entry — add shots to one of a pupil's rounds, hole by hole.
 *  Totals-only rounds only: a round saved hole by hole redirects
 *  to its scorecard, where its shots live inline. */
export default async function CoachRoundShotsPage({
  searchParams,
}: {
  searchParams: { round?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/practice/shots");

  const roundId = Number(searchParams.round ?? "");
  const supabase = createClient();

  const { data: round } =
    Number.isFinite(roundId) && roundId > 0
      ? await supabase.from("rounds").select("*").eq("id", roundId).single()
      : { data: null as RoundRow | null };
  const r = round as RoundRow | null;

  if (!r) {
    return (
      <div className="space-y-5">
        <h1 className="font-display text-2xl font-bold text-masters-800">Round shots</h1>
        <EmptyState title="Round not found" ctaHref="/coach/practice" ctaLabel="Back to practice & rounds">
          That round is not one of your pupils&apos; rounds.
        </EmptyState>
      </div>
    );
  }

  // Holed rounds take their shots inline in the scorecard — this
  // page is only the route for totals-only rounds.
  const holes = await fetchRoundHoles(supabase, [r.id]);
  if (holes.length > 0) redirect(`/coach/practice?pupil=${r.pupil_id}`);

  const { data: pupil } = await supabase
    .from("profiles")
    .select("id, full_name, email, pupil_tier")
    .eq("id", r.pupil_id)
    .single();  const p = pupil as { id: string; full_name: string | null; email: string; pupil_tier: string } | null;
  const isPaid = p?.pupil_tier === "paid";
  const shots: RoundShotRow[] = await fetchRoundShots(supabase, [r.id]);
  const { data: goals } = await supabase
    .from("targets_goals")
    .select("current_handicap")
    .eq("pupil_id", r.pupil_id)
    .single();
  const handicap = (goals as { current_handicap: number | null } | null)?.current_handicap ?? null;

  if (!isPaid) {
    return (
      <div className="space-y-5">
        <h1 className="font-display text-2xl font-bold text-masters-800">Round shots</h1>
        <section className="card box-dark space-y-3">
          <p className="font-display text-xl text-masters-800">
            Shot-by-shot rounds are a Paid feature
          </p>
          <p className="text-sm leading-6 text-slate-600">
            {p?.full_name ?? p?.email ?? "This pupil"} is on the Free plan, so
            rounds — and shot-by-shot entry — are not tracked. Their Combine
            score still updates on Free.
          </p>
          <Link href={`/coach/practice?pupil=${r.pupil_id}`} className="btn-secondary w-auto px-4 py-2">
            Back to practice &amp; rounds
          </Link>
        </section>
      </div>
    );
  }

  return (
    <ShotEntry
      round={r}
      shots={shots}
      pupilId={r.pupil_id}
      backHref={`/coach/practice?pupil=${r.pupil_id}`}
      handicap={handicap}
      viewerId={session.userId}
    />
  );
}
