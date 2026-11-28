export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { toggleAssignment } from "@/app/actions-stage2";
import { SubmitButton } from "@/app/submit-button";

/** Pupil drills — this week's assignments, tick off, full library. */
export default async function PupilDrillsPage() {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "pupil") redirect("/coach/drills");

  const supabase = createClient();
  const { data: assignments } = await supabase
    .from("drill_assignments")
    .select("*, drills(*)")
    .eq("pupil_id", session.userId)
    .order("created_at", { ascending: true });
  const { data: drills } = await supabase
    .from("drills")
    .select("*")
    .order("id", { ascending: true });
  const isPaid = session.profile.pupil_tier === "paid";
  const rows = assignments ?? [];
  const done = rows.filter((a) => a.completed).length;

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Drills this week</h1>
          <p className="text-sm text-slate-500">
            {done} of {rows.length} done
          </p>
        </div>
        <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      {!rows.length ? (
        <div className="card text-center">
          <p className="font-display text-xl text-masters-800">No drills assigned yet</p>
          <p className="mt-2 text-sm text-slate-500">
            Your coach sets drills here after a lesson — usually the ones
            that fix whatever your last Combine said was leaking.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {rows.map((a) => {
            const d = a.drills as { title: string; category: string; description: string; reps: string; focus_area: string } | null;
            if (!d) return null;
            return (
              <li key={a.id} className="card">
                <form action={toggleAssignment} className="flex items-start gap-3">
                  <input type="hidden" name="assignment_id" value={a.id} />
                  <input
                    type="checkbox"
                    name="completed"
                    defaultChecked={a.completed}
                    aria-label={`Mark ${d.title} done`}
                    className="mt-1 h-5 w-5 shrink-0 accent-emerald-700"
                  />
                  <div className="min-w-0 flex-1">
                    <p className={`font-semibold ${a.completed ? "text-slate-400 line-through" : "text-slate-900"}`}>
                      {d.title}
                    </p>
                    <p className="text-sm text-slate-500">
                      {d.category} · {d.reps}
                    </p>
                    {d.description ? <p className="mt-1 text-sm text-slate-600">{d.description}</p> : null}
                  </div>
                  <SubmitButton
                    className="shrink-0 text-sm font-semibold text-masters-700 underline"
                    pendingLabel="Saving…"
                  >
                    Save
                  </SubmitButton>
                </form>
              </li>
            );
          })}
        </ul>
      )}

      <section className="card">
        <h2 className="font-display text-xl text-masters-800">Drill library</h2>
        <p className="mt-1 text-sm text-slate-500">
          {isPaid
            ? "Paid — the full library is yours."
            : "Free — you can see the full library, but only the 5 basic drills (★) can be assigned to you. Paid (£12/month) unlocks the rest."}
        </p>
        <ul className="mt-3 space-y-2">
          {(drills ?? []).map((d) => (
            <li key={d.id} className="flex items-start justify-between gap-2 border-t border-slate-100 pt-2 text-sm">
              <span>
                <span className="font-semibold text-slate-900">
                  {d.title} {d.is_basic ? "★" : ""}
                </span>
                <span className="block text-slate-500">
                  {d.category} · {d.reps}
                </span>
              </span>
              {isPaid || d.is_basic ? null : (
                <span className="shrink-0 rounded-full bg-azalea-100 px-2 py-0.5 text-xs font-semibold text-azalea-800">
                  Paid
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
