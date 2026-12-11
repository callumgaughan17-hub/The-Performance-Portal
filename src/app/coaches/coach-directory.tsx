import Link from "next/link";
import {
  listPublicCoaches,
  listPublicPackages,
  type PublicCoach,
} from "@/lib/public-coaches";
import PartnershipLockup from "@/app/coaches/partnership-lockup";
import SettingsSection from "@/app/settings-section";
import { effectivePackages } from "@/lib/pricing";
import { fmtPence } from "@/lib/booking";

/** Short bio excerpt for a directory card. */
function excerpt(bio: string | null, max = 140): string | null {
  if (!bio) return null;
  const text = bio.trim();
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

/** Initials avatar — same look as the sign-up cards on the home page. */
function CoachInitial({ name }: { name: string }) {
  return (
    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-teal-600 text-xl font-bold text-white">
      {name.trim().charAt(0).toUpperCase() || "C"}
    </span>
  );
}

/** Coach photo when one is set, initials avatar otherwise. */
function CoachAvatar({ coach }: { coach: PublicCoach }) {
  if (coach.photo_url) {
    return (
      <img
        src={coach.photo_url}
        alt=""
        className="h-12 w-12 shrink-0 rounded-full object-cover"
      />
    );
  }
  return <CoachInitial name={coach.full_name ?? "Golf coach"} />;
}

/**
 * The all-coaches directory cards, shared by the /coaches page
 * and the signed-out home page (below the sign-in / join buttons,
 * so a pupil can browse coaches before signing up).
 *
 * variant "page": the /coaches page, which supplies its own
 * heading; shows the empty state when no coach is listed.
 * variant "home": a collapsed dropdown (the settings-page
 * collapsible style) under the sign-in / join buttons; renders
 * nothing at all when no coach is listed — an empty directory
 * never shows on the landing page.
 */
export default async function CoachDirectory({
  variant = "page",
}: {
  variant?: "page" | "home";
}) {
  const [coaches, allPackages] = await Promise.all([
    listPublicCoaches(),
    listPublicPackages(),
  ]);

  // Cheapest visible package per coach, for the "from £X" line.
  const fromPrice = new Map<string, number>();
  for (const coach of coaches) {
    const rows = allPackages.filter(
      (p) => p.coach_id === null || p.coach_id === coach.id,
    );
    const visible = effectivePackages(rows).filter((p) => p.active);
    if (visible.length) {
      const cheapest = visible[0];
      if (cheapest) fromPrice.set(coach.id, cheapest.price_pence);
    }
  }

  if (!coaches.length) {
    if (variant === "home") return null;
    return (
      <section className="card box-dark">
        <h2 className="font-semibold text-masters-800">
          No coaches listed yet
        </h2>
        <p className="mt-1 text-sm leading-6 text-slate-600">
          No coach has switched their public page on yet — check back
          soon.
        </p>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          Are you a coach?{" "}
          <Link
            href="/sign-up?role=coach"
            className="font-semibold text-masters-700 underline"
          >
            Sign up
          </Link>{" "}
          and switch your public page on from Coach Settings.
        </p>
      </section>
    );
  }

  const cards = (
    <section className="space-y-3 md:grid md:grid-cols-2 md:gap-4 md:space-y-0">
        {coaches.map((coach: PublicCoach) => {
          const name = coach.full_name ?? "Golf coach";
          const price = fromPrice.get(coach.id);
          const bio = excerpt(coach.bio);
          return (
            <Link
              key={coach.id}
              href={`/coaches/${coach.public_slug}`}
              className="card box-dark block space-y-3"
            >
              <span className="flex items-start gap-3">
                <CoachAvatar coach={coach} />
                <span>
                  <span className="block font-display text-2xl font-bold leading-tight text-slate-900">
                    {name}
                  </span>
                  {coach.club ? (
                    <span className="mt-0.5 block text-sm text-slate-600">
                      {coach.club}
                    </span>
                  ) : null}
                  {coach.location?.trim() ? (
                    <span className="mt-0.5 flex items-center gap-1 text-sm text-slate-600">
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
                    </span>
                  ) : null}
                </span>
              </span>
              {bio ? (
                <span className="block text-sm leading-6 text-slate-600">
                  {bio}
                </span>
              ) : null}
              <PartnershipLockup coach={coach} size="card" />
              <span className="flex items-center justify-between gap-2 text-sm">
                {price !== undefined ? (
                  <span className="font-semibold text-masters-700">
                    Lessons from {fmtPence(price)}
                  </span>
                ) : (
                  <span className="text-slate-500">
                    Packages on request
                  </span>
                )}
                <span className="font-semibold text-gold">
                  View coach →
                </span>
              </span>
            </Link>
          );
        })}
    </section>
  );

  if (variant === "page") return cards;

  return (
    <SettingsSection
      title="Find your coach"
      summary={`${coaches.length} coach${coaches.length === 1 ? "" : "es"}`}
      contentClassName="space-y-4 pt-4"
    >
      <p className="text-sm leading-6 text-slate-600">
        Golf coaches on The Performance Portal — swing video feedback,
        drills, Combine tests and goals, in one place. Pick a coach to
        see their packages and join them.
      </p>
      {cards}
    </SettingsSection>
  );
}
