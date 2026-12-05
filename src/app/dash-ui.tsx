import Link from "next/link";

/* Shared bits for the redesigned dashboards (Dashboard Redesign
   Mockup). Server components — no client state. */

export function BellIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-6 w-6"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.7 21a2 2 0 0 1-3.4 0" />
    </svg>
  );
}

/** Green count circle for the "N things need you today" line. */
export function DashCount({ n }: { n: number }) {
  return <span className="dash-count">{n}</span>;
}

/** Gold numbered pin on a hero title ("1" James W. — Approach play). */
export function DashPin({ n }: { n: number }) {
  return <span className="dash-hero-pin">{n}</span>;
}

/** Progress track — green fill, or gold for the handicap goal. */
export function DashTrack({
  pct,
  gold = false,
}: {
  pct: number;
  gold?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div className="dash-track" aria-label={`${Math.round(clamped)}%`}>
      <div
        className={gold ? "dash-track-fill dash-track-fill-gold" : "dash-track-fill"}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

/** One row of the "Everything else" list. */
export function DashListRow({
  href,
  icon,
  label,
  badge,
}: {
  href: string;
  icon: string;
  label: string;
  badge?: string;
}) {
  return (
    <Link href={href} className="dash-list-row">
      <span className="dash-list-icon" aria-hidden="true">
        {icon}
      </span>
      <span>{label}</span>
      {badge ? <span className="dash-list-badge">{badge}</span> : null}
      <span className="dash-list-chev" aria-hidden="true">
        ›
      </span>
    </Link>
  );
}
