// ISR: public coach data is already cached for 5 minutes
// (public-coaches.ts); cache the page on the same cadence
// instead of rendering it fresh for every visitor.
export const revalidate = 300;

import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPublicCoach, publicPackagesForCoach } from "@/lib/public-coaches";
import PartnershipLockup from "@/app/coaches/partnership-lockup";
import {
  launchMonitorLabel,
  testSourceLabel,
  defaultTestSource,
} from "@/lib/launch-monitor";
import { inviteLink } from "@/lib/appUrl";
import { fmtPence } from "@/lib/booking";
import { PRICING } from "@/lib/pricing";

type Props = {
  params: { slug: string };
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const coach = await getPublicCoach(params.slug);
  // notFound() here (not just in the page) is what makes an unknown
  // slug answer a real 404: a page-level notFound() renders the
  // not-found UI but leaves the status at 200 (soft 404), which
  // Google would still try to index.
  if (!coach) notFound();
  const name = coach.full_name ?? "Golf coach";
  const place = coach.club ? ` in ${coach.club}` : "";
  const description = coach.bio?.trim()
    ? coach.bio.trim().slice(0, 155)
    : `${name} — golf coaching with swing video feedback, drills, Combine tests and goals on The Performance Portal.`;
  return {
    title: `${name} — Golf Coach${place} | The Performance Portal`,
    description,
  };
}

export default async function CoachPage({ params }: Props) {
  const coach = await getPublicCoach(params.slug);
  if (!coach) notFound();

  const name = coach.full_name ?? "Golf coach";
  const packages = await publicPackagesForCoach(coach.id);
  const testLabel = testSourceLabel(defaultTestSource(coach.launch_monitor));
  const paidPrice = `£${(PRICING.pupil.paid.priceMonthlyPence / 100).toFixed(2)}`;
  const trialDays = PRICING.pupil.trial.days;

  return (
    <div className="space-y-5">
      <p className="text-sm">
        <Link
          href="/coaches"
          className="font-semibold text-masters-700 underline"
        >
          ← All coaches
        </Link>
      </p>

      <section className="card box-dark space-y-3">
        <div className="flex items-start gap-3">
          {coach.photo_url ? (
            <img
              src={coach.photo_url}
              alt={`${name} — profile photo`}
              className="h-20 w-20 shrink-0 rounded-full object-cover"
            />
          ) : (
            <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-teal-600 text-3xl font-bold text-white">
              {name.trim().charAt(0).toUpperCase() || "C"}
            </span>
          )}
          <div>
            <h1 className="font-display text-3xl font-bold leading-tight text-slate-900">
              {name}
            </h1>
            {coach.club ? (
              <p className="mt-0.5 text-sm text-slate-600">{coach.club}</p>
            ) : null}
            {coach.location?.trim() ? (
              <p className="mt-0.5 flex items-center gap-1 text-sm text-slate-600">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                >
                  <path d="M12 21s-7-5.5-7-11a7 7 0 1 1 14 0c0 5.5-7 11-7 11Z" />
                  <circle cx="12" cy="10" r="2.5" />
                </svg>
                {coach.location.trim()}
              </p>
            ) : null}
            <p className="mt-1 flex flex-wrap gap-2 text-xs font-bold">
              <span className="rounded-full bg-white/15 px-3 py-1.5 text-masters-800 ring-1 ring-masters-200">
                {launchMonitorLabel(coach.launch_monitor)}
              </span>
              {coach.years_playing ? (
                <span className="rounded-full bg-gold-soft px-3 py-1.5 text-slate-700">
                  Playing golf for {coach.years_playing} years
                </span>
              ) : null}
            </p>
          </div>
        </div>
        {coach.bio?.trim() ? (
          <p className="text-sm leading-6 text-slate-600">{coach.bio.trim()}</p>
        ) : null}
        <PartnershipLockup coach={coach} size="profile" />
      </section>

      <section className="card box-dark space-y-3">
        <h2 className="font-display text-xl text-masters-800">
          Lessons &amp; packages
        </h2>
        {!packages.length ? (
          <p className="text-sm text-slate-500">
            No packages listed yet — join {name.split(" ")[0]} to see
            what&apos;s on offer.
          </p>
        ) : (
          <ul className="space-y-3">
            {packages.map((p) => (
              <li
                key={p.id}
                className="rounded-xl border border-slate-200 p-3"
              >
                <p className="text-sm font-semibold text-slate-900">
                  {p.name} — {fmtPence(p.price_pence)}
                </p>
                <p className="text-xs text-slate-500">
                  {p.lessons_count} × {p.duration_mins ?? 60}-minute lesson credit
                  {p.lessons_count > 1 ? "s" : ""} · credits last{" "}
                  {p.duration_days} days
                </p>
                {p.blurb ? (
                  <p className="mt-1 text-sm text-slate-600">{p.blurb}</p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-slate-500">
          Lesson payments go to your coach, not the platform. Packages are
          bought after you join.
        </p>
      </section>

      <section className="card box-dark space-y-3">
        <h2 className="font-display text-xl text-masters-800">
          What&apos;s included
        </h2>
        <ul className="space-y-2 text-sm leading-6 text-slate-600">
          <li>✓ Swing video feedback from your coach</li>
          <li>✓ Drills set by your coach</li>
          <li>✓ {testLabel} tests, Targets &amp; Goals</li>
          <li>✓ Messaging with your coach (Paid plan)</li>
          <li>
            ✓ Rewards — goal reached, weekly drills, referral and
            leaderboard
          </li>
        </ul>
        <p className="rounded-xl bg-gold-soft px-3 py-2 text-sm text-slate-700">
          Start on Free, or go Paid at {paidPrice}/month — your first{" "}
          {trialDays} days of Paid are free, no card taken.
        </p>
      </section>

      {coach.invite_code ? (
        <Link href={inviteLink(coach.invite_code)} className="btn-primary">
          Join {name.split(" ")[0]} as my coach
        </Link>
      ) : (
        <p className="rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-600">
          Ask {name.split(" ")[0]} for their invite code to join them.
        </p>
      )}
    </div>
  );
}
