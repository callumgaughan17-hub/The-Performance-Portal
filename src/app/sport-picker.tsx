"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { canSeeDarts } from "@/lib/darts";

/**
 * "Select your sport" — founder-only while darts is built hidden
 * (Stage 1, 12 Dec 2026). The homepage itself stays static/ISR:
 * this client component checks the session in the browser and
 * renders nothing for signed-out visitors and non-founders, so
 * the public page is byte-for-byte what it was.
 *
 * Signed-in founders normally never see "/" (middleware sends them
 * to their dashboard); they reach the picker via "/?sport=1",
 * which middleware lets through for founders only. At darts
 * launch this becomes the public homepage flow from the mockup:
 * hero, Select your sport, then that sport's coach/pupil entry,
 * create account and find a coach.
 */

type Sport = "golf" | "darts";

const SPORTS: {
  id: Sport | "tennis" | "padel";
  label: string;
  badge: string;
  selectable: boolean;
}[] = [
  { id: "golf", label: "Golf", badge: "Live", selectable: true },
  { id: "darts", label: "Darts", badge: "New", selectable: true },
  { id: "tennis", label: "Tennis", badge: "Coming soon", selectable: false },
  { id: "padel", label: "Padel", badge: "Coming soon", selectable: false },
];

function DartboardBadge() {
  return (
    <svg viewBox="0 0 48 48" className="h-12 w-12" aria-hidden>
      <circle cx="24" cy="24" r="22" fill="#111" />
      <circle cx="24" cy="24" r="17" fill="#f5f0e6" />
      <circle cx="24" cy="24" r="12" fill="#111" />
      <circle cx="24" cy="24" r="7" fill="#0a5c2e" />
      <circle cx="24" cy="24" r="3.5" fill="#c8102e" />
    </svg>
  );
}

export default function SportPicker() {
  const [isFounder, setIsFounder] = useState(false);
  const [sport, setSport] = useState<Sport | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;
        const { data: profile } = await supabase
          .from("profiles")
          .select("is_founder")
          .eq("id", user.id)
          .single();
        if (!cancelled && canSeeDarts(profile)) setIsFounder(true);
      } catch {
        // Signed out / not configured — render nothing.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!isFounder) return null;

  const entry =
    sport === "darts"
      ? {
          coachHref: "/darts/coach",
          pupilHref: "/darts",
          coachBlurb:
            "See your squad, their averages and Test Centre scores, set drills and goals.",
          pupilBlurb:
            "Score legs, see your average and checkout %, your drills and your focus.",
        }
      : {
          coachHref: "/sign-up?role=coach",
          pupilHref: "/sign-up?role=pupil",
          coachBlurb:
            "See your pupils, clear the swings waiting for feedback, set drills, Combines and goals.",
          pupilBlurb:
            "See your focus, your coach's feedback, this week's drills, your Combine trend and your goal handicap.",
        };

  return (
    <section className="space-y-3">
      <div className="card box-dark border-gold/60">
        <h2 className="text-center font-display text-2xl font-bold text-white">
          Select your sport
        </h2>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {SPORTS.map((option) => {
            const selected = sport === option.id;
            const inner = (
              <>
                {option.id === "darts" ? (
                  <DartboardBadge />
                ) : (
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-masters-700 font-display text-xl font-bold text-gold-bright ring-1 ring-gold/60">
                    {option.label[0]}
                  </span>
                )}
                <span className="mt-2 block font-display text-lg font-bold text-white">
                  {option.label}
                </span>
                <span
                  className={
                    option.selectable
                      ? "badge mt-1 bg-gold-bright text-[#1c1917]"
                      : "badge mt-1 bg-white/15 text-white/75"
                  }
                >
                  {option.badge}
                </span>
              </>
            );
            const className = `flex flex-col items-center rounded-2xl border p-4 text-center ${
              selected
                ? "border-gold-bright bg-masters-700"
                : "border-gold/40 bg-masters-800"
            } ${option.selectable ? "" : "opacity-60"}`;
            return option.selectable ? (
              <button
                key={option.id}
                type="button"
                onClick={() => setSport(option.id as Sport)}
                aria-pressed={selected}
                className={className}
              >
                {inner}
              </button>
            ) : (
              <div key={option.id} className={className} aria-disabled>
                {inner}
              </div>
            );
          })}
        </div>
      </div>

      {sport && (
        <div className="space-y-3 md:grid md:grid-cols-2 md:gap-4 md:space-y-0">
          <Link
            href={entry.coachHref}
            className="card box-dark block border-masters-200 p-5"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-teal-600 text-xl font-bold text-white">
              C
            </span>
            <span className="mt-3 block font-display text-2xl font-bold text-slate-900">
              I&apos;m a Coach
            </span>
            <span className="mt-1 block text-sm leading-6 text-slate-600">
              {entry.coachBlurb}
            </span>
          </Link>
          <Link
            href={entry.pupilHref}
            className="card box-dark block border-sky-200 p-5"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-sky-500 text-xl font-bold text-white">
              P
            </span>
            <span className="mt-3 block font-display text-2xl font-bold text-slate-900">
              I&apos;m a Pupil
            </span>
            <span className="mt-1 block text-sm leading-6 text-slate-600">
              {entry.pupilBlurb}
            </span>
          </Link>
          <Link href="/sign-in" className="btn-secondary">
            Sign in
          </Link>
          <Link href="/sign-up?role=pupil" className="btn-secondary">
            Create account — 14 days Paid free
          </Link>
          <Link href="/coaches" className="btn-secondary md:col-span-2">
            Find a coach
          </Link>
        </div>
      )}
    </section>
  );
}
