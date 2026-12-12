import Image from "next/image";
import Link from "next/link";
import AccountDeletedBanner from "@/app/account-deleted-banner";
import CoachDirectory from "@/app/coaches/coach-directory";
import SportPicker from "@/app/sport-picker";

/* Public landing page. The signed-in redirect (coach -> /coach,
   pupil -> /pupil) lives in middleware, so this page does no auth
   work. The coach directory below the sign-in / join buttons reads
   the cached public-coach data (5-minute cache, cookieless), so a
   pupil can browse coaches before signing up without slowing the
   page down. (The header logo still links here — middleware sends
   a signed-in user on to their dashboard, so the logo stays a
   "back to dashboard" button.) */
// ISR on the coach-directory data cadence (5 minutes).
export const revalidate = 300;

export default function Home() {
  const configured =
    !!process.env.NEXT_PUBLIC_SUPABASE_URL &&
    !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  return (
    <div className="space-y-5">
      {/* Client-side only (?account=deleted) — page stays static. */}
      <AccountDeletedBanner />
      <section className="hero-panel overflow-hidden rounded-2xl px-5 py-8 text-center">
        <div className="flex justify-center">
          <Image
            src="/tpp-logo-badge-sheen.png"
            alt="The Performance Portal logo"
            width={112}
            height={112}
            className="h-28 w-28"
          />
        </div>
        <h1 className="mt-4 font-display text-3xl font-bold leading-tight text-white">
          The <em className="text-gold-bright">Performance</em> Portal
        </h1>
        <p className="mx-auto mt-3 max-w-xs text-sm leading-6 text-white/85">
          The Coach &amp; Client Hub — swings, feedback, drills, Trackman
          Combine and goals, in one place.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2 text-xs font-bold">
          <span className="rounded-full bg-white/15 px-3 py-1.5 text-white ring-1 ring-white/30">▶ Swings</span>
          <span className="rounded-full bg-gold-bright px-3 py-1.5 text-[#1c1917]">✓ Drills</span>
          <span className="rounded-full bg-sky-400 px-3 py-1.5 text-white">◎ Combine</span>
          <span className="rounded-full bg-emerald-400 px-3 py-1.5 text-[#052e16]">★ Goals</span>
        </div>
      </section>

      {/* Founder-only while darts is built hidden: renders nothing
          for the public, so this page stays static/ISR. Founders
          reach it via /?sport=1 (middleware lets them through). */}
      <SportPicker />

      {!configured && (
        <section className="card border-amber-300 bg-amber-50">
          <h2 className="font-semibold text-amber-900">
            Set-up needed before anyone can sign in
          </h2>
          <p className="mt-1 text-sm text-amber-800">
            This is Stage 1: the code is ready, but no Supabase project is
            connected yet. Follow{" "}
            <code className="font-mono text-xs">README.md</code> — create a
            free Supabase project, run{" "}
            <code className="font-mono text-xs">supabase/schema.sql</code>,
            add the keys to <code className="font-mono text-xs">.env.local</code>,
            then deploy free on Vercel. No accounts, keys or deployments
            have been created for you.
          </p>
        </section>
      )}

      <section className="space-y-3 md:grid md:grid-cols-2 md:gap-4 md:space-y-0">
        <Link href="/sign-up?role=coach" className="card box-dark block border-masters-200 p-5">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-teal-600 text-xl font-bold text-white">
            C
          </span>
          <span className="mt-3 block font-display text-2xl font-bold text-slate-900">
            I&apos;m a Coach
          </span>
          <span className="mt-1 block text-sm leading-6 text-slate-600">
            See your pupils, clear the swings waiting for feedback, set drills,
            Combines and goals.
          </span>
        </Link>
        <Link href="/sign-up?role=pupil" className="card box-dark block border-sky-200 p-5">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-sky-500 text-xl font-bold text-white">
            P
          </span>
          <span className="mt-3 block font-display text-2xl font-bold text-slate-900">
            I&apos;m a Pupil
          </span>
          <span className="mt-1 block text-sm leading-6 text-slate-600">
            See your focus, your coach&apos;s feedback, this week&apos;s drills,
            your Combine trend and your goal handicap.
          </span>
        </Link>
        <Link href="/sign-in" className="btn-secondary">
          Sign in
        </Link>
        <Link href="/join" className="btn-secondary">
          Join my coach — I have an invite code
        </Link>
      </section>

      {/* All coaches, viewable before sign-up/sign-in. Renders
          nothing if no coach has their public page on. */}
      <CoachDirectory variant="home" />

      <section className="card box-dark">
        <h2 className="font-semibold text-masters-800">No coach yet? No problem.</h2>
        <p className="mt-1 text-sm leading-6 text-slate-600">
          Sign up as a pupil and use the free features on your own —
          Combine tests, practice logging, rounds and goals. Upgrade to Paid
          (£14.99/month) whenever you like, no coach needed. Join a
          coach later with an invite code to unlock lessons, swing
          feedback, messaging and drills from your coach.
        </p>
      </section>

      <section className="card box-dark">
        <h2 className="font-semibold text-masters-800">How it works</h2>
        {/* The page has four steps, not three — each keeps its copy
            verbatim, styled as a visual step with a gold number. */}
        <ol className="mt-4 space-y-4">
          {[
            "Coaches sign up with email and password — founders are free forever.",
            "Each coach gets an invite code to share with their pupils.",
            "Pupils sign up and use the free features on their own — joining a coach with an invite code is optional, and pupils who join see only their own coach.",
            "Pupils start on Free. Paid is £14.99/month, paid by the pupil — upgrade from their plan page (Stripe test mode only, no real money moves).",
          ].map((step, i) => (
            <li key={i} className="flex items-start gap-3">
              <span
                aria-hidden
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,#f2c94c,#d97706)] text-sm font-bold text-[#1c1917] shadow"
              >
                {i + 1}
              </span>
              <p className="pt-1 text-sm leading-6 text-slate-600">{step}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
