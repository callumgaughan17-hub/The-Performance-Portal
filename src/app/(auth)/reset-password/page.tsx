"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Spinner } from "@/app/submit-button";

/**
 * Set a new password after following a reset link.
 * The user arrives here with a recovery session: /auth/callback
 * exchanged the code from the email link and redirected here, and the
 * middleware refreshes that session on every request. Without a
 * session the link is invalid/expired and no password can be set.
 */
export default function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  // null = still checking for a recovery session.
  const [hasSession, setHasSession] = useState<boolean | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        // Defensive fallback: if Supabase ever delivers the tokens in
        // the URL hash (implicit flow) instead of via /auth/callback,
        // pick them up so the reset still works.
        const hash = new URLSearchParams(window.location.hash.slice(1));
        const accessToken = hash.get("access_token");
        const refreshToken = hash.get("refresh_token");
        if (accessToken && refreshToken) {
          await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          window.history.replaceState(null, "", window.location.pathname);
        }
        const { data } = await supabase.auth.getSession();
        if (!cancelled) setHasSession(!!data.session);
      } catch {
        if (!cancelled) setHasSession(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const { error: updateError } = await supabase.auth.updateUser({
        password,
      });
      if (updateError) throw updateError;
      // End the recovery session so the new password must be used to sign in.
      await supabase.auth.signOut();
      setDone(true);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Could not update your password. Try again.";
      setError(
        /expired|invalid|jwt|session|not authenticated/i.test(message)
          ? "That reset link has expired or was already used. Request a new link from the forgot-password page."
          : message
      );
    } finally {
      setBusy(false);
    }
  }

  if (hasSession === null) {
    return (
      <div className="card box-dark space-y-3">
        <h1 className="text-xl font-bold text-masters-800">Choose a new password</h1>
        <p className="text-sm text-slate-600">Checking your reset link…</p>
      </div>
    );
  }

  if (done) {
    return (
      <div className="card box-dark space-y-3">
        <h1 className="text-xl font-bold text-masters-800">Password updated</h1>
        <p className="text-sm text-slate-600">
          Your password has been changed. Sign in with your new password.
        </p>
        <Link href="/sign-in" className="btn-primary">
          Go to sign in
        </Link>
      </div>
    );
  }

  if (!hasSession) {
    return (
      <div className="card box-dark space-y-3">
        <h1 className="text-xl font-bold text-masters-800">
          This reset link isn&apos;t valid
        </h1>
        <p className="text-sm text-slate-600">
          The link has expired or was already used. Reset links only work
          once — request a fresh one and use it straight away.
        </p>
        <Link href="/forgot-password" className="btn-primary">
          Request a new reset link
        </Link>
        <p className="text-center text-sm text-slate-500">
          <Link href="/sign-in" className="font-semibold text-masters-700 underline">
            Back to sign in
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="card box-dark space-y-4">
      <h1 className="text-xl font-bold text-masters-800">Choose a new password</h1>
      <form onSubmit={onSubmit} className="space-y-3">
        <div>
          <label className="label" htmlFor="password">New password</label>
          <input
            id="password"
            type="password"
            className="input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
          />
          <p className="mt-1 text-xs text-slate-500">At least 8 characters.</p>
        </div>
        <div>
          <label className="label" htmlFor="confirm-password">Confirm new password</label>
          <input
            id="confirm-password"
            type="password"
            className="input"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
          />
        </div>
        {error && (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
            {/expired|already used/i.test(error) && (
              <>
                {" "}
                <Link href="/forgot-password" className="font-semibold underline">
                  Request a new link
                </Link>
              </>
            )}
          </p>
        )}
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? (
            <span className="inline-flex items-center gap-2">
              <Spinner />
              Updating password…
            </span>
          ) : (
            "Update password"
          )}
        </button>
      </form>
      <p className="text-center text-sm text-slate-500">
        <Link href="/sign-in" className="font-semibold text-masters-700 underline">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
