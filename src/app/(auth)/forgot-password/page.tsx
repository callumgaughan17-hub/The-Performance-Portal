"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Spinner } from "@/app/submit-button";

const SENT_MESSAGE =
  "If an account exists for that email, a reset link is on its way. Check your inbox (and spam folder) — the link expires after a while, so use it soon.";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("error") === "expired") {
      setNotice(
        "That reset link has expired or was already used. Request a new one below."
      );
    }
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const supabase = createClient();
      // Deliberately ignore the result: whether or not an account exists
      // for this email, the user sees the same message, so the page never
      // reveals if an email is registered. Supabase sends the email itself.
      await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
      });
      setDone(true);
    } catch (err) {
      // Only a setup problem (Supabase not configured) is shown as an
      // error; any reset failure is indistinguishable from success.
      if (err instanceof Error && /not configured/i.test(err.message)) {
        setError(err.message);
      } else {
        setDone(true);
      }
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="card box-dark space-y-3">
        <h1 className="text-xl font-bold text-masters-800">Check your email</h1>
        <p className="text-sm text-slate-600">{SENT_MESSAGE}</p>
        <Link href="/sign-in" className="btn-primary">
          Back to sign in
        </Link>
        <p className="text-center text-sm text-slate-500">
          No email arrived?{" "}
          <button
            type="button"
            onClick={() => setDone(false)}
            className="font-semibold text-masters-700 underline"
          >
            Try again
          </button>
        </p>
      </div>
    );
  }

  return (
    <div className="card box-dark space-y-4">
      <h1 className="text-xl font-bold text-masters-800">Reset your password</h1>
      <p className="text-sm text-slate-600">
        Enter the email you signed up with and we&apos;ll send you a link to
        choose a new password.
      </p>
      <form onSubmit={onSubmit} className="space-y-3">
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
          />
        </div>
        {notice && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">{notice}</p>
        )}
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? (
            <span className="inline-flex items-center gap-2">
              <Spinner />
              Sending link…
            </span>
          ) : (
            "Send reset link"
          )}
        </button>
      </form>
      <p className="text-center text-sm text-slate-500">
        Remembered it?{" "}
        <Link href="/sign-in" className="font-semibold text-masters-700 underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
