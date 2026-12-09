"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  buyTierSubscription,
  cancelTierSubscription,
  type Stage9Result,
} from "@/app/actions-stage9";
import { useIsNativeApp } from "@/lib/native-app";

/**
 * Stage 9 — plan actions (client): Upgrade to Paid (Stripe Checkout)
 * and Cancel at period end. buyTierSubscription returns the Checkout
 * URL instead of redirecting from the server, so this component sends
 * the pupil there; cancel shows the result inline.
 *
 * The upgrade button is hidden inside the native iOS/Android app:
 * memberships are sold on the website only (Apple bans steering to
 * external payment). Cancelling stays available everywhere — it takes
 * no payment.
 */
export function UpgradeButton({ label }: { label: string }) {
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
      const res: Stage9Result = await buyTierSubscription();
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
  const [result, setResult] = useState<Stage9Result | null>(null);

  async function onClick() {
    setBusy(true);
    try {
      const res = await cancelTierSubscription();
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
        {busy ? "Cancelling…" : "Cancel Paid at the end of this month"}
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
