export const dynamic = "force-dynamic";

import Image from "next/image";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";

export default async function Home() {
  // If Supabase is configured and the user is signed in, send them on.
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .single();
      if (profile?.role === "coach") redirect("/coach");
      if (profile?.role === "pupil") redirect("/pupil");
    }
  } catch {
    // Not configured yet — fall through to the setup landing page.
  }

  const configured =
    !!process.env.NEXT_PUBLIC_SUPABASE_URL &&
    !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  return (
    <div className="space-y-5">
      <section className="hero-panel overflow-hidden rounded-2xl px-5 py-8 text-center">
        <div className="flex justify-center">
          <Image
            src="/tpp-logo.png"
            alt="The Performance Portal logo"
            width={112}
            height={112}
            className="h-28 w-28 rounded-full ring-2 ring-azalea-400"
          />
        </div>
        <p className="font-display mt-4 text-5xl font-bold text-white drop-shadow">TPP</p>
        <h1 className="mt-1 text-sm font-bold tracking-[0.22em] text-gold-bright">
          THE PERFORMANCE PORTAL
        </h1>
        <p className="mx-auto mt-3 max-w-xs text-sm leading-6 text-white/85">
          The hub for coach and pupil — swings, feedback, drills, Trackman
          Combine and goals, in one place.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2 text-xs font-bold">
          <span className="rounded-full bg-white/15 px-3 py-1.5 text-white ring-1 ring-white/30">▶ Swings</span>
          <span className="rounded-full bg-gold-bright px-3 py-1.5 text-[#1c1917]">✓ Drills</span>
          <span className="rounded-full bg-sky-400 px-3 py-1.5 text-white">◎ Combine</span>
          <span className="rounded-full bg-emerald-400 px-3 py-1.5 text-[#052e16]">★ Goals</span>
        </div>
        <p className="mt-5 inline-flex rounded-full bg-azalea-100 px-3 py-1 text-xs font-semibold text-azalea-800">
          Paid plan £12/month · Stripe test mode only — no real money moves
        </p>
      </section>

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

      <section className="space-y-3">
        <Link href="/sign-up?role=coach" className="btn-primary">
          I&apos;m a coach — sign up
        </Link>
        <Link href="/sign-up?role=pupil" className="btn-secondary">
          I&apos;m a pupil — sign up
        </Link>
        <Link href="/sign-in" className="btn-secondary">
          Sign in
        </Link>
        <Link href="/join" className="btn-secondary">
          Join my coach — I have an invite code
        </Link>
      </section>

      <section className="card">
        <h2 className="font-semibold text-masters-800">How it works</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-600">
          <li>Coaches sign up with email and password — founders are free forever.</li>
          <li>Each coach gets an invite code to share with their pupils.</li>
          <li>Pupils sign up, join their coach, and see only their own coach.</li>
          <li>Pupils start on Free. Paid is £12/month, paid by the pupil — upgrade from their plan page (Stripe test mode only, no real money moves).</li>
        </ol>
      </section>
    </div>
  );
}
