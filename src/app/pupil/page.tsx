export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions";
import { SubmitButton } from "@/app/submit-button";
import { getUnreadCounts } from "@/lib/messages";
import { PRICING } from "@/lib/pricing";

export default async function PupilDashboard() {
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
  if (profile.role !== "pupil") redirect("/coach");

  const coach = profile.coach_id
    ? await supabase
        .from("profiles")
        .select("full_name, email")
        .eq("id", profile.coach_id)
        .single()
        .then((r) => r.data)
    : null;

  const isPaid = profile.pupil_tier === "paid";

  const counts = await getUnreadCounts(supabase, user.id, "pupil");

  return (
    <div className="space-y-5">
      <section className="card">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-masters-800">
              Hi, {profile.full_name ?? "pupil"}
            </h1>
            <p className="mt-1 text-sm text-slate-500">{profile.email}</p>
          </div>
          <span className={`badge ${isPaid ? "badge-paid" : "badge-free"}`}>
            {isPaid ? "Paid — £12/month" : "Free"}
          </span>
        </div>
        <form action={signOut} className="mt-4">
          <SubmitButton className="btn-secondary" pendingLabel="Signing out…">
            Sign out
          </SubmitButton>
        </form>
      </section>

      <nav className="grid grid-cols-2 gap-2" aria-label="Pupil sections">
        <a href="/pupil/swings" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Swings
        </a>
        <a href="/pupil/drills" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Drills
        </a>
        <a href="/pupil/combine" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Combine
        </a>
        <a href="/pupil/practice" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Practice
        </a>
        <a href="/pupil/bookings" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Bookings
        </a>
        <a href="/pupil/messages" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Messages
          {counts.unreadMessages > 0 ? (
            <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-azalea-500 px-1.5 text-xs font-bold text-white">
              {counts.unreadMessages}
            </span>
          ) : null}
        </a>
        <a href="/pupil/inbox" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Inbox
          {counts.unreadNotifications > 0 ? (
            <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-azalea-500 px-1.5 text-xs font-bold text-white">
              {counts.unreadNotifications}
            </span>
          ) : null}
        </a>
      </nav>

      <section className="card space-y-3">
        <h2 className="font-semibold text-masters-800">Your coach</h2>
        {coach ? (
          <p className="text-sm text-slate-600">
            <strong>{coach.full_name ?? coach.email}</strong>
            <br />
            <span className="text-slate-500">{coach.email}</span>
          </p>
        ) : (
          <>
            <p className="text-sm text-slate-600">
              You haven&apos;t joined a coach yet. Ask your coach for their
              invite code, then join them.
            </p>
            <Link href="/join" className="btn-primary">Join my coach</Link>
          </>
        )}
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold text-masters-800">Your plan</h2>
        <p className="text-sm text-slate-600">
          {isPaid
            ? `Paid — 3 video check-ins between each lesson, full drills, full Combine history, messaging, practice and Rewards.`
            : `Free — lesson swings only, 5 basic drills, latest Combine score only. Beta pupils are free for now; Paid (£${PRICING.pupil.paid.priceMonthlyPence / 100}/month) unlocks 3 video check-ins between lessons, the full drill library, full Combine history and messaging.`}
        </p>
        {!isPaid && (
          <p className="rounded-xl bg-azalea-100 px-3 py-2 text-sm text-azalea-800">
            Paid upgrade (£12/month, Stripe) is coming later — no card is taken in this beta.
          </p>
        )}
      </section>

      <section className="card">
        <h2 className="font-semibold text-masters-800">Stage 6 — what&apos;s here, what&apos;s next</h2>
        <p className="mt-1 text-sm text-slate-600">
          Stage 6 is live: log practice sessions (reps, score, how it
          felt) with streaks, and log on-course rounds — score vs par,
          greens, fairways, putts and Strokes Gained-style putting.
          Stage 5 stays: video tools on your swings — draw on a
          video, slow motion and side-by-side comparison. Stage 4
          stays: message your coach, and check your Inbox
          for lesson, feedback, drill and payment notifications.
          Stage 3 stays: book lessons, buy lesson packages (Stripe
          test mode only — no real money moves), and see your credits
          and receipts. Still to come: Rewards and the leaderboard.
        </p>
      </section>
    </div>
  );
}
