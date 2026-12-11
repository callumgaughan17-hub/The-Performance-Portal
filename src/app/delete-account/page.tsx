import type { Metadata } from "next";
import Link from "next/link";

/**
 * Public account-deletion page — the URL Google Play's data safety
 * form asks for, and the route for anyone who cannot sign in.
 * No sign-in needed to read it. The in-app flow it describes is
 * src/app/delete-account-form.tsx + src/lib/account-deletion.ts;
 * keep the wording here in step with what that code actually does.
 */

const CONTACT = "info@theperformanceportal.co.uk";

export const metadata: Metadata = {
  title: "Delete your account — The Performance Portal",
  description:
    "How to delete your The Performance Portal account and data, in the app or by email.",
};

export default function DeleteAccountPage() {
  return (
    <div className="space-y-5">
      <div className="card box-dark">
        <h1 className="font-display text-3xl font-bold text-masters-800">
          Delete your account
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          You can delete your The Performance Portal account and your
          data at any time. Deletion is permanent and cannot be
          undone.
        </p>
      </div>

      <section className="card box-dark space-y-2">
        <h2 className="font-display text-xl font-bold text-masters-800">
          Delete it yourself in the app
        </h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm leading-6 text-slate-600">
          <li>Sign in to The Performance Portal.</li>
          <li>
            Pupils: open <strong>Your profile</strong>. Coaches: open{" "}
            <strong>Coach Settings</strong>.
          </li>
          <li>
            Open the <strong>Delete my account</strong> section at the
            bottom of the page.
          </li>
          <li>
            Enter your password, type <strong>DELETE</strong> to
            confirm, and tap{" "}
            <strong>Delete my account permanently</strong>.
          </li>
        </ol>
        <p className="text-sm leading-6 text-slate-600">
          Your account is deleted straight away and you are signed
          out. Any subscription (pupil Paid or the coach plan) is
          cancelled first, so you will not be charged again.
        </p>
        <p>
          <Link href="/sign-in" className="btn-primary">
            Sign in to delete my account
          </Link>
        </p>
      </section>

      <section className="card box-dark space-y-2">
        <h2 className="font-display text-xl font-bold text-masters-800">
          Can&apos;t sign in?
        </h2>
        <p className="text-sm leading-6 text-slate-600">
          Email us at{" "}
          <a
            href={`mailto:${CONTACT}?subject=Delete%20my%20account`}
            className="font-semibold text-masters-700 underline"
          >
            {CONTACT}
          </a>{" "}
          from the email address on your account, with the subject
          &ldquo;Delete my account&rdquo;. We will verify the request
          and delete your account and data{" "}
          <strong>within 30 days</strong> — usually much sooner — and
          confirm by email when it is done.
        </p>
      </section>

      <section className="card box-dark space-y-2">
        <h2 className="font-display text-xl font-bold text-masters-800">
          What is deleted
        </h2>
        <p className="text-sm leading-6 text-slate-600">
          Your profile and sign-in, swing videos and photos,
          voice-overs, feedback, drills, test results, practice and
          round history, messages, notifications, bookings, unused
          lesson credits and reward vouchers. Coaches: your public
          coach page, diary, packages, drills and invite code are
          also deleted; your pupils are not deleted — they become
          standalone players and keep their own data.
        </p>
        <p className="text-sm leading-6 text-slate-600">
          The only records kept are anonymised financial records —
          payment and commission amounts and dates with no name or
          account attached — which we must retain for accounts and
          tax. Card details are handled by Stripe and never stored by
          us; Stripe keeps its own transaction records under its
          privacy policy.
        </p>
        <p className="text-sm leading-6 text-slate-600">
          For more on how we handle your data, see our{" "}
          <Link
            href="/privacy"
            className="font-semibold text-masters-700 underline"
          >
            privacy notice
          </Link>
          .
        </p>
      </section>
    </div>
  );
}
