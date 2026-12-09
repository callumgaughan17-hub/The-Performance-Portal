"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  buyCoachSubscription,
  cancelCoachSubscription,
  type CoachBillingResult,
} from "@/app/actions-coach-billing";
import type { CoachAccess } from "@/lib/coach-billing";
import { fmtDayYear } from "@/lib/booking";
import { useIsNativeApp } from "@/lib/native-app";

/**
 * Coach billing actions (client): Subscribe to the coach plan
 * (Stripe Checkout, test mode) and Cancel at period end — the same
 * pattern as the pupil plan actions (src/app/pupil/plan/
 * plan-actions.tsx). buyCoachSubscription returns the Checkout URL
 * instead of redirecting from the server, so this component sends
 * the coach there; cancel shows the result inline.
 *
 * CoachBillingBanner is the dashboard banner: trial ending, grace,
 * or frozen — each with a subscribe button. Founders and paying
 * coaches never see it (the dashboard only renders it for the
 * trial / grace / frozen states). Inside the native app the banner
 * shows the account state only, with no subscribe button or
 * subscribe wording: the coach plan is sold on the website only.
 */
export function SubscribeButton({ label }: { label: string }) {
  const { ready, native } = useIsNativeApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Not rendered until the native check has run, so the button never
  // flashes on screen inside the app.
  if (!ready || native) return null;

  async function onClick() {
    setError(null);
    setBusy(true);
    try {
      const res: CoachBillingResult = await buyCoachSubscription();
      if (!res.ok || !res.checkoutUrl) {
        setError(res.error ?? "Could not start the checkout. Try again — no payment was taken.");
        return;
      }
      window.location.href = res.checkoutUrl;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start the checkout. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <button type="button" onClick={onClick} disabled={busy} className="btn-primary">
        {busy ? "Starting checkout…" : label}
      </button>
      {error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      ) : null}
    </div>
  );
}

export function CancelButton({ cancelsOn }: { cancelsOn: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CoachBillingResult | null>(null);

  async function onClick() {
    setBusy(true);
    try {
      const res = await cancelCoachSubscription();
      setResult(res);
      if (res.ok) router.refresh();
    } catch (e) {
      setResult({
        ok: false,
        error: e instanceof Error ? e.message : "Could not cancel. Try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  if (cancelsOn) return null;
  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={onClick}
        disabled={busy}
        className="btn-secondary"
      >
        {busy ? "Cancelling…" : "Cancel coach plan at the end of this month"}
      </button>
      {result && !result.ok && result.error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{result.error}</p>
      ) : null}
      {result?.ok && result.message ? (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{result.message}</p>
      ) : null}
    </div>
  );
}

export function CoachBillingBanner({ access }: { access: CoachAccess }) {
  const { ready, native } = useIsNativeApp();
  // Inside the native app there is no way to subscribe (website-only
  // selling), so the banner states the account position only — no
  // subscribe wording, no subscribe button. Until the check has run,
  // render the no-subscribe variant so nothing flashes in-app.
  const showSubscribe = ready && !native;
  if (access.state === "trial") {
    return (
      <div className="rounded-2xl border-2 border-gold bg-amber-50 px-4 py-3">
        <p className="text-sm font-semibold text-amber-900">
          Your free trial ends{" "}
          {access.endsAt ? fmtDayYear(access.endsAt) : ""} —{" "}
          {access.daysLeft === 1
            ? "tomorrow"
            : `${access.daysLeft} days left`}
        </p>
        {showSubscribe ? (
          <>
            <p className="mt-1 text-sm text-amber-800">
              After that it&apos;s £39.99/month to keep coaching — subscribe
              now and there&apos;s no gap.
            </p>
            <div className="mt-3">
              <SubscribeButton label="Subscribe — £39.99/month" />
            </div>
          </>
        ) : null}
      </div>
    );
  }
  if (access.state === "grace") {
    return (
      <div className="rounded-2xl border-2 border-gold bg-amber-50 px-4 py-3">
        <p className="text-sm font-semibold text-amber-900">
          Your trial has ended — you have {access.daysLeft === 1 ? "1 day" : `${access.daysLeft} days`} of grace left
          {access.endsAt ? ` (until ${fmtDayYear(access.endsAt)})` : ""}
        </p>
        <p className="mt-1 text-sm text-amber-800">
          You still have full access for now. When grace runs out your
          account turns read-only — you&apos;ll still see everything,
          but you won&apos;t be able to book lessons, set drills or
          message pupils{showSubscribe ? " until you subscribe" : ""}.
        </p>
        {showSubscribe ? (
          <div className="mt-3">
            <SubscribeButton label="Subscribe — £39.99/month" />
          </div>
        ) : null}
      </div>
    );
  }
  if (access.state === "frozen") {
    return (
      <div className="rounded-2xl border-2 border-gold bg-amber-50 px-4 py-3">
        <p className="text-sm font-semibold text-amber-900">
          Your account is read-only
        </p>
        <p className="mt-1 text-sm text-amber-800">
          Your trial and grace period have ended, so you can see your
          pupils, lessons and history but you can&apos;t book lessons,
          set drills, send feedback or messages, or take on new
          pupils. Nothing has been deleted
          {showSubscribe ? " — subscribe and everything comes straight back" : ""}.
        </p>
        {showSubscribe ? (
          <div className="mt-3">
            <SubscribeButton label="Subscribe — £39.99/month" />
          </div>
        ) : null}
      </div>
    );
  }
  return null;
}
