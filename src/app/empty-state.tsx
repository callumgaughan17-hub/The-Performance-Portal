import Link from "next/link";
import type { ReactNode } from "react";

/** Friendly empty state: plain-English line plus a gold call to action
    for the next step, instead of a bare "No X yet" line. */
export default function EmptyState({
  title,
  children,
  ctaHref,
  ctaLabel,
}: {
  title: string;
  children: ReactNode;
  ctaHref?: string;
  ctaLabel?: string;
}) {
  return (
    <div className="card box-dark space-y-3 text-center">
      <p className="font-display text-xl text-masters-800">{title}</p>
      <p className="text-sm text-slate-500">{children}</p>
      {ctaHref && ctaLabel ? (
        <Link href={ctaHref} className="btn-gold w-full">
          {ctaLabel}
        </Link>
      ) : null}
    </div>
  );
}
