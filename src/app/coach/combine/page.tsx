export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { YARDAGES, type CombineRow } from "@/lib/combine";
import { CombinePanel } from "@/app/combine-panel";
import CombineImportForm from "@/app/combine-import-form";
import CombineCsvForm from "@/app/combine-csv-form";
import { addCombine, saveTargetsGoals } from "@/app/actions-stage2";
import { SubmitButton } from "@/app/submit-button";

/** Coach Combine — pick a pupil, see their tests, add a test, edit goals. */
export default async function CoachCombinePage({
  searchParams,
}: {
  searchParams: { pupil?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/combine");

  const supabase = createClient();
  const { data: pupils } = await supabase
    .from("profiles")
    .select("id, full_name, email, pupil_tier")
    .eq("coach_id", session.userId)
    .eq("role", "pupil")
    .order("created_at", { ascending: true });
  const list = pupils ?? [];
  const pupilId = searchParams.pupil ?? list[0]?.id ?? null;
  const pupil = list.find((p) => p.id === pupilId) ?? null;

  const { data: tests } = pupil
    ? await supabase
        .from("combines")
        .select("*")
        .eq("pupil_id", pupil.id)
        .order("test_date", { ascending: true })
    : { data: [] as CombineRow[] };
  const { data: goals } = pupil
    ? await supabase.from("targets_goals").select("*").eq("pupil_id", pupil.id).single()
    : { data: null as {
        current_handicap: number | null;
        goal_handicap: number | null;
        target_date: string | null;
        potential_note: string;
        focus: string;
      } | null };

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Combine &amp; Goals</h1>
          <p className="text-sm text-slate-500">Trackman Combine tests and Targets &amp; Goals, per pupil.</p>
        </div>
        <Link href="/coach" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      {!list.length ? (
        <div className="card text-center">
          <p className="font-display text-xl text-masters-800">No pupils yet</p>
          <p className="mt-2 text-sm text-slate-500">
            Share your invite code — once a pupil joins, their Combine tests
            and goals live here.
          </p>
        </div>
      ) : (
        <>
          <form className="card flex items-center gap-3">
            <label className="label mb-0 shrink-0" htmlFor="pupil-pick">Pupil</label>
            <select id="pupil-pick" name="pupil" defaultValue={pupil?.id ?? ""} className="input">
              {list.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name ?? p.email}
                </option>
              ))}
            </select>
            <button type="submit" className="btn-secondary w-auto shrink-0 px-4 py-2">
              View
            </button>
          </form>

          {pupil ? (
            <>
              <CombinePanel tests={(tests ?? []) as CombineRow[]} limited={false} />

              <CombineImportForm pupilId={pupil.id} pupilLabel={pupil.full_name ?? pupil.email} />

              <CombineCsvForm pupilId={pupil.id} pupilLabel={pupil.full_name ?? pupil.email} />

              <form action={addCombine} className="card space-y-3">
                <h2 className="font-display text-xl text-masters-800">
                  Add a Combine test by hand — {pupil.full_name ?? pupil.email}
                </h2>
                <p className="text-sm text-slate-500">
                  Or paste the Trackman link above and the numbers fill
                  themselves in. This form is the fallback when there is
                  no link.
                </p>
                <input type="hidden" name="pupil_id" value={pupil.id} />
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="test-date">Test date</label>
                    <input id="test-date" name="test_date" type="date" className="input" required />
                  </div>
                  <div>
                    <label className="label" htmlFor="total-score">Total Combine score</label>
                    <input id="total-score" name="total_score" type="number" step="0.1" className="input" required placeholder="e.g. 63" />
                  </div>
                </div>
                <div>
                  <p className="label">Distance from pin, by yardage (yards — leave blank if unknown)</p>
                  <div className="grid grid-cols-3 gap-2">
                    {YARDAGES.map((y) => (
                      <label key={y} className="block text-xs font-medium text-slate-600">
                        {y === "Driver" ? "Driver" : `${y} yds`}
                        <input name={`yard_${y}`} type="number" step="0.1" className="input mt-1" placeholder="—" />
                      </label>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="drive-distance">Drive distance (yds)</label>
                    <input id="drive-distance" name="drive_distance" type="number" step="0.1" className="input" />
                  </div>
                  <div>
                    <label className="label" htmlFor="drive-offline">Drive offline (yds)</label>
                    <input id="drive-offline" name="drive_offline" type="number" step="0.1" className="input" />
                  </div>
                </div>
                <div>
                  <p className="label">Strokes Gained-style (from Trackman / myTrackman — leave 0 if unknown)</p>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-xs font-medium text-slate-600">
                      Driving
                      <input name="sg_driving" type="number" step="0.1" className="input mt-1" placeholder="0" />
                    </label>
                    <label className="block text-xs font-medium text-slate-600">
                      Approach 120–180y
                      <input name="sg_approach_long" type="number" step="0.1" className="input mt-1" placeholder="0" />
                    </label>
                    <label className="block text-xs font-medium text-slate-600">
                      Approach 60–100y
                      <input name="sg_approach_short" type="number" step="0.1" className="input mt-1" placeholder="0" />
                    </label>
                    <label className="block text-xs font-medium text-slate-600">
                      Short game
                      <input name="sg_short_game" type="number" step="0.1" className="input mt-1" placeholder="0" />
                    </label>
                    <label className="block text-xs font-medium text-slate-600">
                      Putting (by hand — Combine doesn&apos;t test it)
                      <input name="sg_putting" type="number" step="0.1" className="input mt-1" placeholder="—" />
                    </label>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Labelled “Strokes Gained-style” in the app — these are
                    from Combine data, not official on-course Strokes Gained.
                  </p>
                </div>
                <SubmitButton className="btn-primary" pendingLabel="Saving test…">
                  Save Combine test
                </SubmitButton>
              </form>

              <form action={saveTargetsGoals} className="card space-y-3">
                <h2 className="font-display text-xl text-masters-800">
                  Targets &amp; Goals — {pupil.full_name ?? pupil.email}
                </h2>
                <input type="hidden" name="pupil_id" value={pupil.id} />
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="current-hcp">Current handicap</label>
                    <input
                      id="current-hcp"
                      name="current_handicap"
                      type="number"
                      step="0.1"
                      className="input"
                      defaultValue={goals?.current_handicap ?? ""}
                      placeholder="e.g. 18"
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="goal-hcp">Goal handicap</label>
                    <input
                      id="goal-hcp"
                      name="goal_handicap"
                      type="number"
                      step="0.1"
                      className="input"
                      defaultValue={goals?.goal_handicap ?? ""}
                      placeholder="e.g. 12"
                    />
                  </div>
                </div>
                <div>
                  <label className="label" htmlFor="target-date">Target date</label>
                  <input
                    id="target-date"
                    name="target_date"
                    type="date"
                    className="input"
                    defaultValue={goals?.target_date ?? ""}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="focus">Current focus</label>
                  <input
                    id="focus"
                    name="focus"
                    className="input"
                    defaultValue={goals?.focus ?? ""}
                    placeholder="e.g. Approach 60–100y — biggest leak"
                  />
                </div>
                <div>
                  <label className="label" htmlFor="potential">Potential — coach&apos;s note</label>
                  <textarea
                    id="potential"
                    name="potential_note"
                    rows={2}
                    className="input"
                    defaultValue={goals?.potential_note ?? ""}
                    placeholder="What you think this pupil can reach, and why."
                  />
                </div>
                <SubmitButton className="btn-primary" pendingLabel="Saving…">
                  Save Targets &amp; Goals
                </SubmitButton>
              </form>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
