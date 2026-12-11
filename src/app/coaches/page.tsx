// ISR: public coach data is already cached for 5 minutes
// (public-coaches.ts); cache the page on the same cadence
// instead of rendering it fresh for every visitor.
export const revalidate = 300;

import type { Metadata } from "next";
import CoachDirectory from "@/app/coaches/coach-directory";

export const metadata: Metadata = {
  title: "Golf Coaches | The Performance Portal",
  description:
    "Find a golf coach on The Performance Portal — swing video feedback, drills, Trackman Combine tests and goals, in one place.",
};

export default function CoachesPage() {
  return (
    <div className="space-y-5">
      <section>
        <h1 className="font-display text-3xl font-bold leading-tight text-masters-800">
          Find your coach
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Golf coaches on The Performance Portal — swing video feedback,
          drills, Combine tests and goals, in one place. Pick a coach to
          see their packages and join them.
        </p>
      </section>

      <CoachDirectory />
    </div>
  );
}
