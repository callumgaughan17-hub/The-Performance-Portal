export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createInviteCode, signOut } from "@/app/actions";
import { PRICING } from "@/lib/pricing";

export default async function CoachDashboard() {
  let supabase;
  try {
    supabase = createClient();
  } catch {
    // Supabase not configured yet — send to sign-in, which explains setup.
    redirect("/sign-in");
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/sign-in");

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();
  if (!profile) redirect("/sign-in");
  if (profile.role !== "coach") redirect("/pupil");

  const { data: pupils } = await supabase
    .from("profiles")
    .select("id, full_name, email, pupil_tier, created_at")
    .eq("coach_id", user.id)
    .eq("role", "pupil")
    .order("created_at", { ascending: true });

  return (
    <div className="space-y-5">
      <section className="card">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-masters-800">
              Coach — {profile.full_name ?? profile.email}
            </h1>
            <p className="mt-1 text-sm text-slate-500">{profile.email}</p>
          </div>
          {profile.is_founder ? (
            <span className="badge badge-founder">Founder · free forever</span>
          ) : (
            <span className="badge badge-free">Beta · free</span>
          )}
        </div>
        <form action={signOut} className="mt-4">
          <button className="btn-secondary" type="submit">Sign out</button>
        </form>
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold text-masters-800">Invite pupils</h2>
        <p className="text-sm text-slate-600">
          Share your invite code with a pupil. They sign up, enter the code,
          and join your group — they only ever see you as their coach.
        </p>
        {profile.invite_code ? (
          <p className="rounded-xl bg-masters-50 px-4 py-3 text-center text-lg font-bold tracking-widest text-masters-700">
            {profile.invite_code}
          </p>
        ) : (
          <form action={createInviteCode}>
            <button className="btn-primary" type="submit">Create my invite code</button>
          </form>
        )}
        <p className="text-xs text-slate-400">
          Invite link (once deployed): {process.env.NEXT_PUBLIC_APP_URL ?? "your-app-url"}/join
          {profile.invite_code ? `?code=${profile.invite_code}` : ""}
        </p>
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold text-masters-800">
          Your pupils ({pupils?.length ?? 0})
        </h2>
        {!pupils?.length ? (
          <p className="text-sm text-slate-500">
            No pupils yet. Share your invite code above — they&apos;ll appear here once they join.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {pupils.map((p) => (
              <li key={p.id} className="flex items-center justify-between py-2">
                <div>
                  <p className="text-sm font-semibold">{p.full_name ?? p.email}</p>
                  <p className="text-xs text-slate-400">{p.email}</p>
                </div>
                <span className={`badge ${p.pupil_tier === "paid" ? "badge-paid" : "badge-free"}`}>
                  {p.pupil_tier === "paid" ? "Paid £12/mo" : "Free"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h2 className="font-semibold text-masters-800">Stage 1 — what&apos;s here, what&apos;s next</h2>
        <p className="mt-1 text-sm text-slate-600">
          Stage 1 is the foundation: real logins, roles, your pupil list and
          invite code. Swings, drills, Combine, booking, messaging, video
          annotation, practice, Rewards and the leaderboard are Stage 2+ —
          they are <strong>not</strong> in this build yet.
        </p>
        <p className="mt-2 text-sm text-slate-600">
          Pricing: beta pupils are free; Paid is £{PRICING.pupil.paid.priceMonthlyPence / 100}/month later.
          No payments are live in Stage 1.
        </p>
      </section>
    </div>
  );
}
