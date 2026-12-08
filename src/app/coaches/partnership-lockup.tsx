/**
 * TPP × coach partnership lockup — shown on the public coach page
 * and the Find your coach directory card.
 *
 * Two sources, in priority order:
 *  1. partnership_logo_url — a pre-made composite image (TPP badge
 *     × coach logo, gold ×), made by hand. Currently the two
 *     founders' black-background versions. Shown as-is inside a
 *     gold-edged frame so the black rectangle reads as a deliberate
 *     plaque on the dark-green cards, not a pasted-on box.
 *  2. logo_url — the coach's own brand logo, uploaded in Coach
 *     Settings. Rendered as a live lockup: TPP badge + gold × +
 *     their logo, in their logo's own colours (the site does NOT
 *     recolour it gold — that treatment is a manual job).
 * Neither set → renders nothing, and the card/page layout is
 * untouched.
 */

import type { PublicCoach } from "@/lib/public-coaches";

type Props = {
  coach: Pick<
    PublicCoach,
    "full_name" | "logo_url" | "partnership_logo_url"
  >;
  /** "card" = compact strip on the directory card; "profile" = a
   * touch larger on the coach's own page. */
  size: "card" | "profile";
};

export default function PartnershipLockup({ coach, size }: Props) {
  const name = coach.full_name ?? "Golf coach";
  const height = size === "profile" ? "h-16" : "h-12";
  const cross = size === "profile" ? "text-2xl" : "text-xl";
  const logoMax = size === "profile" ? "max-w-40" : "max-w-28";

  if (coach.partnership_logo_url) {
    return (
      <span className="partnership-lockup-frame">
        <img
          src={coach.partnership_logo_url}
          alt={`${name} × The Performance Portal`}
          className={`block ${height} w-auto`}
        />
      </span>
    );
  }

  if (coach.logo_url) {
    return (
      <span className={`flex items-center gap-2 ${height}`}>
        <img
          src="/tpp-logo-badge-sheen.png"
          alt="The Performance Portal"
          className="h-full w-auto"
        />
        <span
          aria-hidden="true"
          className={`font-display font-bold text-gold ${cross}`}
        >
          ×
        </span>
        <img
          src={coach.logo_url}
          alt={`${name} logo`}
          className={`h-full w-auto ${logoMax} object-contain`}
        />
      </span>
    );
  }

  return null;
}
