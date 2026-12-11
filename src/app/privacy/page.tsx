import type { Metadata } from "next";
import Link from "next/link";

// The data controller — keep this as a single constant so the line can be
// updated in one place if the ownership structure changes (sole trader,
// partnership, or limited company; Richard Law's role).
const CONTROLLER = "The Performance Portal Ltd (company number 17626565)";
const REGISTERED_OFFICE =
  "3 Gadwall Walk, Goldthorpe, Rotherham, South Yorkshire S63 9FQ";
const PRIVACY_CONTACT = "info@theperformanceportal.co.uk";

export const metadata: Metadata = {
  title: "Privacy notice — The Performance Portal",
  description:
    "How The Performance Portal collects, uses and looks after your personal data.",
};

export default function PrivacyPage() {
  return (
    <div className="space-y-5">
      <div className="card box-dark">
        <h1 className="font-display text-3xl font-bold text-masters-800">
          Privacy notice
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          This notice explains what personal data The Performance Portal
          collects, why we use it, and what your rights are. It is written in
          plain English — if anything is unclear, ask us at{" "}
          <a
            href={`mailto:${PRIVACY_CONTACT}`}
            className="font-semibold text-masters-700 underline"
          >
            {PRIVACY_CONTACT}
          </a>
          .
        </p>
      </div>

      <section className="card box-dark space-y-2">
        <h2 className="font-display text-xl font-bold text-masters-800">
          Who we are
        </h2>
        <p className="text-sm leading-6 text-slate-600">
          The data controller is {CONTROLLER}. The company is run by its
          co-founders, Callum Gaughan and Richard Law. Our registered office
          is {REGISTERED_OFFICE}. We run The Performance Portal, the Coach
          &amp; Client Hub for swing video, drills, Trackman Combine and
          goals. For anything about privacy, contact us at{" "}
          <a
            href={`mailto:${PRIVACY_CONTACT}`}
            className="font-semibold text-masters-700 underline"
          >
            {PRIVACY_CONTACT}
          </a>
          .
        </p>
      </section>

      <section className="card box-dark space-y-2">
        <h2 className="font-display text-xl font-bold text-masters-800">
          What we collect
        </h2>
        <p className="text-sm leading-6 text-slate-600">
          When you sign up we collect your name and email address, whether
          you are a coach or a pupil, and — for pupils — which coach you have
          joined. As you use the site we also collect your coaching data:
          swing videos, coach feedback and annotations, drills and drill
          assignments, Trackman Combine scores and yardage data, Targets &amp;
          Goals, practice logs, on-course rounds, messages between coach and
          pupil, lesson bookings, package credits and payment receipts. Your
          card details never come to us — payments go through Stripe, and
          Stripe handles the card.
        </p>
      </section>

      <section className="card box-dark space-y-2">
        <h2 className="font-display text-xl font-bold text-masters-800">
          Why we use it
        </h2>
        <p className="text-sm leading-6 text-slate-600">
          We use your data to provide the service you signed up for:
          matching pupils with their coach, swing feedback, drills, Combine
          results and goals, lesson bookings, payment receipts and lesson
          reminders. The lawful basis for using your data is the contract
          with you — we need it to run your account and the coaching you
          asked for.
        </p>
      </section>

      <section className="card box-dark space-y-2">
        <h2 className="font-display text-xl font-bold text-masters-800">
          Who sees it
        </h2>
        <p className="text-sm leading-6 text-slate-600">
          Your coach sees your coaching data, and you see your coach&apos;s
          feedback and drills — that is the point of the site. Behind the
          scenes, your data is handled by the service providers we use to run
          the site: Supabase (database, sign-in and video storage), Vercel
          (hosting), Stripe (payments) and Resend (email). We do not sell
          your personal data to anyone, and we do not show you advertising.
        </p>
      </section>

      <section className="card box-dark space-y-2">
        <h2 className="font-display text-xl font-bold text-masters-800">
          How long we keep it
        </h2>
        <p className="text-sm leading-6 text-slate-600">
          We keep your account and coaching data until you delete your
          account. Swing videos are tidied up after 6 months unless they are
          protected — your latest swing, an annotated swing, or a swing with
          coach feedback is always kept. Payment receipts are kept as long as
          needed for accounts and tax.
        </p>
      </section>

      <section className="card box-dark space-y-2">
        <h2 className="font-display text-xl font-bold text-masters-800">
          Your rights
        </h2>
        <p className="text-sm leading-6 text-slate-600">
          You can ask to see the personal data we hold about you, ask us to
          correct it if it is wrong, ask us to delete your account and your
          data, and ask for a copy of your data. You can also delete your
          account yourself at any time — see{" "}
          <Link
            href="/delete-account"
            className="font-semibold text-masters-700 underline"
          >
            how to delete your account
          </Link>
          . If you are unhappy with how
          we handle your data, you can complain to the Information
          Commissioner&apos;s Office (ICO), the UK data protection regulator.
          To use any of these rights, email us at{" "}
          <a
            href={`mailto:${PRIVACY_CONTACT}`}
            className="font-semibold text-masters-700 underline"
          >
            {PRIVACY_CONTACT}
          </a>
          .
        </p>
      </section>

      <section className="card box-dark space-y-2">
        <h2 className="font-display text-xl font-bold text-masters-800">
          Children
        </h2>
        <p className="text-sm leading-6 text-slate-600">
          Pupils under 13 need a parent or guardian to set up their account.
          For junior pupils, a parent or guardian should be involved in the
          account.
        </p>
      </section>

      <section className="card box-dark space-y-2">
        <h2 className="font-display text-xl font-bold text-masters-800">
          Cookies
        </h2>
        <p className="text-sm leading-6 text-slate-600">
          We only use the essential cookies needed to keep you signed in.
          There are no tracking or advertising cookies.
        </p>
      </section>

      <section className="card box-dark space-y-2">
        <h2 className="font-display text-xl font-bold text-masters-800">
          Trade marks
        </h2>
        <p className="text-sm leading-6 text-slate-600">
          Trackman, FlightScope, SkyTrak and Foresight are trade marks of
          their respective owners. The Performance Portal is not affiliated
          with or endorsed by them. Their names are used only to describe
          the launch-monitor data you can bring into your account.
        </p>
      </section>

      <section className="card box-dark space-y-2">
        <h2 className="font-display text-xl font-bold text-masters-800">
          Changes and contact
        </h2>
        <p className="text-sm leading-6 text-slate-600">
          We may update this notice from time to time, and the date below
          will change when we do. If you have any questions about this
          notice or your data, email us at{" "}
          <a
            href={`mailto:${PRIVACY_CONTACT}`}
            className="font-semibold text-masters-700 underline"
          >
            {PRIVACY_CONTACT}
          </a>
          .
        </p>
        <p className="text-sm text-slate-500">
          Last updated: 11 December 2026
        </p>
      </section>
    </div>
  );
}
