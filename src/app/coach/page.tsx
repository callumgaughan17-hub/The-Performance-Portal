export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createInviteCode, signOut } from "@/app/actions";
import { SubmitButton } from "@/app/submit-button";
import { getUnreadCounts } from "@/lib/messages";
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

  const counts = await getUnreadCounts(supabase, user.id, "coach");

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
          <SubmitButton className="btn-secondary" pendingLabel="Signing out…">
            Sign out
          </SubmitButton>
        </form>
      </section>

      <nav className="grid grid-cols-2 gap-2" aria-label="Coach sections">
        <a href="/coach/swings" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Swings
        </a>
        <a href="/coach/drills" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Drills
        </a>
        <a href="/coach/combine" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Combine
        </a>
        <a href="/coach/practice" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Practice
        </a>
        <a href="/coach/bookings" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Bookings
        </a>
        <a href="/coach/messages" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Messages
          {counts.unreadMessages > 0 ? (
            <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-azalea-500 px-1.5 text-xs font-bold text-white">
              {counts.unreadMessages}
            </span>
          ) : null}
        </a>
        <a href="/coach/inbox" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Inbox
          {counts.unreadNotifications > 0 ? (
            <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-azalea-500 px-1.5 text-xs font-bold text-white">
              {counts.unreadNotifications}
            </span>
          ) : null}
        </a>
      </nav>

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
            <SubmitButton className="btn-primary" pendingLabel="Creating code…">
              Create my invite code
            </SubmitButton>
          </form>
        )}
        <p className="text-xs text-slate-500">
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
                  <p className="text-xs text-slate-500">{p.email}</p>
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
        <h2 className="font-semibold text-masters-800">Stage 6 — what&apos;s here, what&apos;s next</h2>
        <p className="mt-1 text-sm text-slate-600">
          Stage 6 is live: practice logging with streaks, and
          on-course rounds — score vs par, greens, fairways, putts
          and Strokes Gained-style putting, per pupil. Stage 5
          stays: video tools on swings — draw on a video,
          slow motion, side-by-side comparison, and uploads
          compressed in the browser with a 25 MB server-side check.
          Stage 4 stays: coach–pupil messaging (one private thread
          per pupil), an Inbox for booking, payment, lesson, feedback
          and drill notifications, and email reminders — lesson
          tomorrow, feedback ready, drill due — sent by email when
          Resend is set up, in-app if not. Stage 3 stays: lesson
          booking, package credits, Stripe payments in test mode only,
          and receipts. Still to come: Rewards and the leaderboard.
        </p>
        <p className="mt-2 text-sm text-slate-600">
          Pricing: beta pupils are free; Paid is £{PRICING.pupil.paid.priceMonthlyPence / 100}/month later.
          Lesson packages are paid by Stripe test mode only — no real
          money moves yet.
        </p>
      </section>
    </div>
  );
}
