export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { type CombineRow, fmtHcp } from "@/lib/combine";
import { CombinePanel } from "@/app/combine-panel";
import CombineImportForm from "@/app/combine-import-form";
import CombineCsvForm from "@/app/combine-csv-form";
import ManualCombineForm from "@/app/manual-combine-form";
import { TargetsGoalsForm } from "@/app/targets-goals-form";

/** Pupil Combine — own tests, SG-style view, Targets & Goals. */
export default async function PupilCombinePage({
  searchParams,
}: {
  searchParams: { test?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "pupil") redirect("/coach/combine");

  const supabase = createClient();
  const { data: tests } = await supabase
    .from("combines")
    .select("*")
    .eq("pupil_id", session.userId)
    .order("test_date", { ascending: true });
  const { data: goals } = await supabase
    .from("targets_goals")
    .select("*")
    .eq("pupil_id", session.userId)
    .single();
  const isPaid = session.profile.pupil_tier === "paid";
  // ?test=<id> opens an old test in full (from the Performance
  // trend list or the history below); anything else shows the latest.
  const selectedTestId = searchParams.test ? Number(searchParams.test) : null;
  const g = goals as {
    current_handicap: number | null;
    goal_handicap: number | null;
    target_date: string | null;
    potential_note: string;
    focus: string;
  } | null;

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Combine &amp; Goals</h1>
          <p className="text-sm text-slate-500">
            Your Trackman Combine tests and your Targets &amp; Goals.
          </p>
        </div>
        <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      <p>
        <Link href="/pupil/performance" className="text-sm font-semibold text-masters-700 underline">
          See the Performance page — strokes gained by yardage →
        </Link>
      </p>

      <CombinePanel
        tests={(tests ?? []) as CombineRow[]}
        limited={!isPaid}
        selectedId={Number.isFinite(selectedTestId) ? selectedTestId : null}
        baseHref="/pupil/combine"
      />

      <CombineImportForm pupilId={session.userId} pupilLabel="you" />

      <CombineCsvForm pupilId={session.userId} pupilLabel="you" />

      <ManualCombineForm pupilId={session.userId} />

      <section className="card space-y-3">
        <h2 className="font-display text-xl text-masters-800">Targets &amp; Goals</h2>
        {g ? (
          <div className="space-y-2 text-sm">
            <p>
              Current handicap: <span className="font-semibold">{fmtHcp(g.current_handicap)}</span>
              {" → "}Goal: <span className="font-semibold">{fmtHcp(g.goal_handicap)}</span>
              {g.target_date ? ` by ${g.target_date}` : ""}
            </p>
            {g.focus ? (
              <p>
                Focus: <span className="font-semibold">{g.focus}</span>
              </p>
            ) : null}
            {g.potential_note ? (
              <p className="rounded-xl bg-masters-50 px-3 py-2 text-slate-700">
                Coach&apos;s note on your potential: {g.potential_note}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-slate-500">
            No goals set yet — your coach sets these with you after your
            first Combine test.
          </p>
        )}
      </section>

      <TargetsGoalsForm
        pupilId={session.userId}
        pupilLabel={session.profile.full_name ?? "you"}
        goals={g}
        showPotentialNote={false}
      />
    </div>
  );
}
