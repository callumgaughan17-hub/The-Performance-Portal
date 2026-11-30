export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile, getScopedPupil } from "@/lib/stage2";
import { profileDetails, handednessLabel } from "@/lib/profile";
import { fmtHcp } from "@/lib/combine";
import SectionHeading from "@/app/section-heading";

/**
 * A Supabase query that never rejects — the safeQuery pattern from
 * /coach/bookings: a failed fetch degrades to empty data instead of
 * crashing the whole page. It also covers the period before
 * supabase/schema-settings.sql has been run, when the profile
 * columns do not exist yet.
 */
function safeQuery<T>(
  p: PromiseLike<{ data: T | null }>,
): Promise<{ data: T | null }> {
  return Promise.resolve(p).catch(() => ({ data: null }));
}

type TargetsGoalsRow = {
  current_handicap: number | null;
  goal_handicap: number | null;
  target_date: string | null;
  focus: string;
};

/** Coach read-only view of one of their own pupils' profile. */
export default async function CoachPupilProfilePage(props: {
  params: { id: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/coach");
  // Scoped: only the pupil's own coach gets the row — anyone else
  // (another coach, or a pupil id that is not theirs) is sent back
  // to the coach dashboard.
  const pupil = await getScopedPupil(props.params.id, session);
  if (!pupil) redirect("/coach");
  const details = profileDetails(pupil);

  const admin = createAdminClient();
  const goalsRes = await safeQuery(
    admin
      .from("targets_goals")
      .select("current_handicap, goal_handicap, target_date, focus")
      .eq("pupil_id", pupil.id)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  const goals = goalsRes.data as TargetsGoalsRow | null;
  const isPaid = pupil.pupil_tier === "paid";

  const rows: { label: string; value: string }[] = [
    { label: "Home club", value: details.home_club ?? "Not set" },
    { label: "Handedness", value: handednessLabel(details.handedness) },
    {
      label: "Years playing golf",
      value:
        details.years_playing != null
          ? `${details.years_playing} year${details.years_playing === 1 ? "" : "s"}`
          : "Not set",
    },
    {
      label: "Plan",
      value: isPaid ? "Paid — £12/month" : "Free",
    },
  ];

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">
            {pupil.full_name ?? pupil.email}
          </h1>
          <p className="text-sm text-slate-500">{pupil.email}</p>
        </div>
        <Link href="/coach/settings" className="text-sm font-semibold text-masters-700 underline">
          ← Back to Settings
        </Link>
      </section>

      <section className="card space-y-3">
        <SectionHeading>Targets &amp; Goals</SectionHeading>
        {goals ? (
          <div className="space-y-2 text-sm text-slate-600">
            <p>
              Current handicap:{" "}
              <span className="font-semibold text-slate-900">{fmtHcp(goals.current_handicap)}</span>
              {" → "}Goal:{" "}
              <span className="font-semibold text-slate-900">{fmtHcp(goals.goal_handicap)}</span>
              {goals.target_date ? ` by ${goals.target_date}` : ""}
            </p>
            {goals.focus ? (
              <p>
                Focus: <span className="font-semibold text-slate-900">{goals.focus}</span>
              </p>
            ) : (
              <p className="text-slate-500">No focus set yet.</p>
            )}
            <Link href="/coach/combine" className="inline-block text-sm font-semibold text-masters-700 underline">
              Change it in Targets &amp; Goals →
            </Link>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-slate-600">No Targets &amp; Goals set yet.</p>
            <Link href="/coach/combine" className="inline-block text-sm font-semibold text-masters-700 underline">
              Set them in Targets &amp; Goals →
            </Link>
          </div>
        )}
      </section>

      <section className="card space-y-3">
        <SectionHeading>About this pupil</SectionHeading>
        <dl className="space-y-2 text-sm">
          {rows.map((row) => (
            <div key={row.label} className="flex items-baseline justify-between gap-3">
              <dt className="text-slate-500">{row.label}</dt>
              <dd className="text-right font-semibold text-slate-900">{row.value}</dd>
            </div>
          ))}
        </dl>
        {details.about ? (
          <p className="rounded-xl bg-masters-50 px-3 py-2 text-sm text-slate-700">
            {details.about}
          </p>
        ) : (
          <p className="text-sm text-slate-500">
            No note from this pupil yet — what they write on their
            profile page shows here.
          </p>
        )}
      </section>
    </div>
  );
}
