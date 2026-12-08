"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { joinCoachWithCode } from "@/app/actions";
import { Spinner } from "@/app/submit-button";

export default function JoinPage() {
  const [code, setCode] = useState("");
  const [referralCode, setReferralCode] = useState("");
  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get("code");
    if (c) setCode(c);
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [coachName, setCoachName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const name = await joinCoachWithCode(code, referralCode || undefined);
      setCoachName(name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join with that code.");
    } finally {
      setBusy(false);
    }
  }

  if (coachName) {
    return (
      <div className="card box-dark space-y-3">
        <h1 className="text-xl font-bold text-masters-800">You&apos;re in!</h1>
        <p className="text-sm text-slate-600">
          You&apos;ve joined <strong>{coachName}</strong>. You&apos;ll only
          see them as your coach.
        </p>
        <p className="rounded-xl bg-gold-soft px-3 py-2 text-sm text-slate-700">
          Your 14-day free trial of Paid starts today — every Paid
          feature is open to you, no card taken. See{" "}
          <Link href="/pupil/plan" className="font-semibold text-masters-700 underline">
            Your plan
          </Link>{" "}
          for the exact end date.
        </p>
        <Link href="/pupil" className="btn-primary">Go to my dashboard</Link>
      </div>
    );
  }

  return (
    <div className="card box-dark space-y-4">
      <h1 className="text-xl font-bold text-masters-800">Join my coach</h1>
      <p className="text-sm text-slate-600">
        Enter the invite code your coach gave you. You need to be signed in
        as a pupil first — if you aren&apos;t, create a pupil account, then
        come back here.
      </p>
      <form onSubmit={onSubmit} className="space-y-3">
        <div>
          <label className="label" htmlFor="code">Invite code</label>
          <input id="code" className="input uppercase" value={code} onChange={(e) => setCode(e.target.value)} placeholder="TPP-XXXXXX" required autoComplete="off" />
        </div>
        <div>
          <label className="label" htmlFor="referral-code">Referral code (optional)</label>
          <input id="referral-code" className="input uppercase" value={referralCode} onChange={(e) => setReferralCode(e.target.value)} placeholder="TPP-REF-XXXXXX" autoComplete="off" />
          <p className="mt-1 text-xs text-slate-500">
            If another pupil referred you, enter their code here — they
            get 10% off their next package when you join.
          </p>
        </div>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? (
            <span className="inline-flex items-center gap-2">
              <Spinner />
              Joining…
            </span>
          ) : (
            "Join coach"
          )}
        </button>
      </form>
      <p className="text-center text-sm text-slate-500">
        No account yet? <Link href="/sign-up?role=pupil" className="font-semibold text-masters-700 underline">Sign up as a pupil</Link>
      </p>
    </div>
  );
}
