export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { toggleAssignment } from "@/app/actions-stage2";
import { SubmitButton } from "@/app/submit-button";
import EmptyState from "@/app/empty-state";
import SettingsSection from "@/app/settings-section";

import { mondayOfIso, isoDay } from "@/lib/booking";

/** One assignment row — tick off, same in the this-week list and
 * the earlier-drills list below. */
function DrillRow({ a }: { a: {
  id: number;
  completed: boolean;
  drills: { title: string; category: string; description: string; reps: string; focus_area: string } | null;
} }) {
  const d = a.drills;
  if (!d) return null;
  return (
    <li className="card">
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
}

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
  // "This week" is the real current week (Mon–Sun, by created_at) —
  // the same set the coach dashboard, drills page and Rewards read.
  // The old page counted every assignment ever as "this week"
  // (week_label is a literal that never rotates), so a drill set
  // last Sunday still counted as this week's. Earlier assignments
  // stay visible below so a drill set last week can still be
  // ticked off — it just does not count towards this week's total.
  const monday = mondayOfIso(isoDay(new Date()));
  const mondayDate = new Date(
    new Date().getFullYear(),
    new Date().getMonth(),
    new Date().getDate() - ((new Date().getDay() + 6) % 7),
  );
  const sundayDate = new Date(
    mondayDate.getFullYear(),
    mondayDate.getMonth(),
    mondayDate.getDate() + 6,
  );
  const fmtShort = (d: Date) =>
    d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const weekRange =
    mondayDate.getMonth() === sundayDate.getMonth()
      ? `${mondayDate.getDate()} – ${fmtShort(sundayDate)} ${sundayDate.getFullYear()}`
      : `${fmtShort(mondayDate)} – ${fmtShort(sundayDate)} ${sundayDate.getFullYear()}`;
  const allRows = assignments ?? [];
  const weekRows = allRows.filter((a) => (a.created_at ?? "").slice(0, 10) >= monday);
  const earlierRows = allRows.filter((a) => (a.created_at ?? "").slice(0, 10) < monday);
  const rows = weekRows;
  const done = rows.filter((a) => a.completed).length;

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Drills this week</h1>
          <p className="text-sm text-slate-500">
            {done} of {rows.length} done · {weekRange}
          </p>
        </div>
        <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      <SettingsSection title="This week's drills" defaultOpen>
        {!rows.length ? (
          <EmptyState
            title="No drills assigned yet"
            ctaHref="/pupil/bookings"
            ctaLabel="Book a lesson"
          >
            Your coach sets drills here after a lesson — usually the ones
            that fix whatever your last Combine said was leaking.
          </EmptyState>
        ) : (
          <ul className="space-y-3">
            {rows.map((a) => (
              <DrillRow key={a.id} a={a} />
            ))}
          </ul>
        )}
      </SettingsSection>

      {earlierRows.length > 0 ? (
        <SettingsSection
          title="Still to do from earlier weeks"
          summary={`${earlierRows.length} still to do`}
        >
          <p className="text-sm text-slate-500">
            Set before this week — ticking one off here does not count
            towards this week&apos;s total.
          </p>
          <ul className="space-y-3">
            {earlierRows.map((a) => (
              <DrillRow key={a.id} a={a} />
            ))}
          </ul>
        </SettingsSection>
      ) : null}

      <SettingsSection
        title="Drill library"
        summary={`${(drills ?? []).length} drills · ${(drills ?? []).filter((d) => d.is_basic).length} basic ★`}
      >
        <p className="text-sm text-slate-500">
          {isPaid
            ? "Paid — the full library is yours."
            : "Free — you can see the full library, but only the 5 basic drills (★) can be assigned to you. Paid (£12/month) unlocks the rest."}
        </p>
        <p className="text-sm text-slate-500">★ = one of the 5 basic drills (Free plan).</p>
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
      </SettingsSection>
    </div>
  );
}
