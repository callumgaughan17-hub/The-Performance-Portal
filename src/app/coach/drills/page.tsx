export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { addDrill } from "@/app/actions-stage2";
import { AssignDrillForm } from "@/app/assign-drill-form";
import { SubmitButton } from "@/app/submit-button";
import SettingsSection from "@/app/settings-section";

/** Coach drill library — browse, add, assign to a pupil. */
export default async function CoachDrillsPage() {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/drills");

  const supabase = createClient();
  const { data: drills } = await supabase
    .from("drills")
    .select("*")
    .order("id", { ascending: true });
  const { data: pupils } = await supabase
    .from("profiles")
    .select("id, full_name, email, pupil_tier")
    .eq("coach_id", session.userId)
    .eq("role", "pupil")
    .order("created_at", { ascending: true });
  const { data: assignments } = await supabase
    .from("drill_assignments")
    .select("drill_id, pupil_id, completed, created_at")
    .in("pupil_id", (pupils ?? []).map((p) => p.id));

  // The real current week (Mon–Sun), computed from today's date.
  // week_label in the database holds the literal string "This
  // week" for every row ever written, so it can never tell weeks
  // apart — the "this week" counts below are filtered on
  // created_at instead, and the label shows the actual dates.
  const now = new Date();
  const monday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - ((now.getDay() + 6) % 7),
  );
  const sunday = new Date(
    monday.getFullYear(),
    monday.getMonth(),
    monday.getDate() + 6,
  );
  const mondayIso = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
  const fmtShort = (d: Date) =>
    d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const weekRange =
    monday.getMonth() === sunday.getMonth()
      ? `${monday.getDate()} – ${fmtShort(sunday)} ${sunday.getFullYear()}`
      : `${fmtShort(monday)} – ${fmtShort(sunday)} ${sunday.getFullYear()}`;
  const weekAssignments = (assignments ?? []).filter(
    (a) => (a.created_at ?? "").slice(0, 10) >= mondayIso,
  );
  const pupilName = (id: string) => {
    const p = (pupils ?? []).find((pp) => pp.id === id);
    return p ? (p.full_name ?? p.email) : "Pupil";
  };

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Drill library</h1>
          <p className="text-sm text-slate-500">
            {(drills ?? []).length} drills · ★ = one of the 5 basic drills
            (Free plan)
          </p>
          <p className="text-sm text-slate-500">This week · {weekRange}</p>
        </div>
        <Link href="/coach" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      {(pupils ?? []).length > 0 && (drills ?? []).length > 0 ? (
        <SettingsSection title="Assign a drill" defaultOpen>
          <AssignDrillForm pupils={pupils ?? []} drills={drills ?? []} bare />
        </SettingsSection>
      ) : null}

      <SettingsSection
        title="Drill library"
        summary={`${(drills ?? []).length} drill${(drills ?? []).length === 1 ? "" : "s"}`}
        defaultOpen
        contentClassName="space-y-3 pt-3"
      >
      {!(drills ?? []).length ? (
        <div className="card text-center">
          <p className="font-display text-xl text-masters-800">No drills yet</p>
          <p className="mt-2 text-sm text-slate-500">
            Run supabase/schema-stage2.sql — it seeds the 9-drill library.
            You can also add your own below.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {(drills ?? []).map((d) => {
            const assigned = weekAssignments.filter((a) => a.drill_id === d.id);
            return (
              <li key={d.id} className="card space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold text-slate-900">
                    {d.title} {d.is_basic ? <span title="Basic drill (Free plan)">★</span> : null}
                  </h3>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                    {d.category}
                  </span>
                </div>
                {d.description ? <p className="text-sm text-slate-600">{d.description}</p> : null}
                <p className="text-sm text-slate-500">
                  {d.reps ? `${d.reps} · ` : ""}
                  {d.focus_area ? `Focus: ${d.focus_area}` : ""}
                </p>
                {assigned.length ? (
                  <>
                    <p className="text-xs text-slate-500">
                      Assigned to {assigned.length} pupil{assigned.length > 1 ? "s" : ""} this
                      week · {assigned.filter((a) => a.completed).length} done
                    </p>
                    <ul className="space-y-0.5 text-xs text-slate-500">
                      {assigned.map((a) => (
                        <li key={`${a.pupil_id}-${d.id}`}>
                          {pupilName(a.pupil_id)} — {a.completed ? "done" : "to do"}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      </SettingsSection>

      <SettingsSection title="Add a drill" contentClassName="space-y-3 pt-3">
        <form action={addDrill} className="space-y-3">
        <div>
          <label className="label" htmlFor="drill-title">Title</label>
          <input id="drill-title" name="title" className="input" required placeholder="e.g. Towel Under Arm" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="drill-category">Category</label>
            <input id="drill-category" name="category" className="input" placeholder="e.g. Full Swing" />
          </div>
          <div>
            <label className="label" htmlFor="drill-reps">Reps</label>
            <input id="drill-reps" name="reps" className="input" placeholder="e.g. 3 sets of 10" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="drill-focus">Focus area</label>
          <input id="drill-focus" name="focus_area" className="input" placeholder="e.g. Approach 60–100y" />
        </div>
        <div>
          <label className="label" htmlFor="drill-desc">Instructions</label>
          <textarea id="drill-desc" name="description" rows={3} className="input" />
        </div>
        <SubmitButton className="btn-primary" pendingLabel="Adding drill…">
          Add drill
        </SubmitButton>
        </form>
      </SettingsSection>
    </div>
  );
}
