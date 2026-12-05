import Link from "next/link";
import type { Metadata } from "next";

/**
 * Root not-found page — every unknown URL (including a public
 * coach slug that isn't live) lands here.
 *
 * NOTE (verified 2026-12-03, Next 14.2.35): notFound() renders
 * this page but leaves the HTTP status at 200 — a soft 404, not a
 * real one. The robots noindex below is what keeps Google from
 * indexing those URLs; without it a guessed /coaches/<slug> could
 * end up in the index as a "Page not found" page.
 */
export const metadata: Metadata = {
  // Belt and braces for the soft-404 case above: never let a
  // not-found URL into Google's index.
  robots: { index: false, follow: false },
};
export default function NotFound() {
  return (
    <div className="space-y-5">
      <section className="card box-dark space-y-3">
        <h1 className="font-display text-3xl font-bold leading-tight text-masters-800">
          Page not found
        </h1>
        <p className="text-sm leading-6 text-slate-600">
          That page doesn&apos;t exist — it may have moved, or the
          coach&apos;s public page isn&apos;t switched on.
        </p>
        <p>
          <Link href="/" className="btn-primary">
            Back to the home page
          </Link>
        </p>
        <p className="text-sm">
          <Link
            href="/coaches"
            className="font-semibold text-masters-700 underline"
          >
            Browse our coaches →
          </Link>
        </p>
      </section>
    </div>
  );
}
