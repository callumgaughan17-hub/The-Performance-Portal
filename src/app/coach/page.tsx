export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createInviteCode, signOut } from "@/app/actions";
import { SubmitButton } from "@/app/submit-button";
import { getUnreadCounts } from "@/lib/messages";
import { PRICING } from "@/lib/pricing";
import { GiftButtons } from "@/app/coach/gift-buttons";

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

  // select("*") so paid_gifted (Stage 9) is read when the column
  // exists, without breaking the page before schema-stage9.sql
  // has been run (a named column list would fail then).
  const { data: pupils } = await supabase
    .from("profiles")
    .select("*")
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
        <a href="/coach/rewards" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Rewards
        </a>
        <a href="/coach/leaderboard" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Leaderboard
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
            {pupils.map((p) => {
              const gifted = (p as { paid_gifted?: boolean | null }).paid_gifted === true;
              const paid = p.pupil_tier === "paid";
              return (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                  <div>
                    <p className="text-sm font-semibold">{p.full_name ?? p.email}</p>
                    <p className="text-xs text-slate-500">{p.email}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`badge ${paid ? "badge-paid" : "badge-free"}`}>
                      {paid ? (gifted ? "Paid · gifted" : "Paid £12/mo") : "Free"}
                    </span>
                    <GiftButtons
                      pupilId={p.id}
                      pupilName={p.full_name ?? p.email}
                      gifted={gifted}
                      isPaid={paid}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card">
        <h2 className="font-semibold text-masters-800">Stage 9 — what&apos;s here, what&apos;s next</h2>
        <p className="mt-1 text-sm text-slate-600">
          Stage 9 is live: pupil tiers go live — Paid is £12/month,
          paid by the pupil through Stripe (test mode only, so no real
          money moves), with 3 video check-ins between lessons, the
          full drill library, full Combine history, messaging,
          practice streaks and rounds, video tools and full Rewards.
          You can also gift Paid free to a pupil from the list above
          (take it back any time). Stage 8 stays: the Most Improved
          leaderboard — one board per coach, ranked only by how much
          each pupil improved their Combine score in a calendar month,
          never by the highest score. At the end of a month you confirm
          the winner — the most improved pupil on the Paid plan — and
          they get a 10% off next-package voucher in Rewards (pending
          for you to approve). Free pupils can top the board but the
          voucher goes to the most improved Paid pupil. Stage 7 stays:
          Rewards — goal discounts (15% off when a pupil reaches
          their goal handicap), a free coffee when a pupil ticks
          off every drill set for the week, and referral rewards (10%
          off when a referred player joins). Vouchers land as pending
          for you to approve in Rewards, then you mark them used when
          the pupil redeems the code. Stage 6 stays: practice logging
          with streaks, and on-course rounds — score vs par, greens,
          fairways, putts and Strokes Gained-style putting, per pupil.
          Stage 5 stays: video tools on swings — draw on a video,
          slow motion, side-by-side comparison, and uploads
          compressed in the browser with a 25 MB server-side check.
          Stage 4 stays: coach–pupil messaging (one private thread
          per pupil), an Inbox for booking, payment, lesson, feedback
          and drill notifications, and email reminders — lesson
          tomorrow, feedback ready, drill due — sent by email when
          Resend is set up, in-app if not. Stage 3 stays: lesson
          booking, package credits, Stripe payments in test mode only,
          and receipts. Still to come: testing, fixes and polish
          (Stage 10).
        </p>
        <p className="mt-2 text-sm text-slate-600">
          Pricing: Paid is £{PRICING.pupil.paid.priceMonthlyPence / 100}/month, paid by the pupil
          through Stripe test mode — no real money moves yet. Gift
          Paid free to beta pupils from the list above.
          Lesson packages are paid by Stripe test mode only.
        </p>
      </section>
    </div>
  );
}
