"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Spinner } from "@/app/submit-button";

export default function SignInPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // While we check whether this browser already has a live session,
  // the form stays hidden — a signed-in user never sees it.
  const [checkingSession, setCheckingSession] = useState(true);

  // Already signed in (e.g. the app was launched onto /sign-in from
  // a home-screen icon saved there, or the browser restored the
  // page)? Go straight to the dashboard — the coach dashboard
  // redirects pupils to /pupil. The middleware has already signed
  // out anyone who unticked "Stay signed in", so a live session
  // here means they chose to stay signed in.
  useEffect(() => {
    let cancelled = false;
    createClient()
      .auth.getSession()
      .then(({ data: { session } }) => {
        if (cancelled) return;
        if (session) window.location.href = "/coach";
        else setCheckingSession(false);
      })
      .catch(() => {
        if (!cancelled) setCheckingSession(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Pre-tick to the last choice (default: stay signed in).
  useEffect(() => {
    const m = document.cookie.match(/(?:^|; )tpp-remember-me=([^;]*)/);
    if (m) setRememberMe(m[1] !== "0");
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) throw signInError;
      // Stay signed in: a persistent flag the middleware reads, plus a
      // session cookie the browser drops on close. Unchecked + no alive
      // cookie on the next visit = signed out (see middleware).
      document.cookie = `tpp-remember-me=${rememberMe ? "1" : "0"}; path=/; max-age=${400 * 24 * 60 * 60}; SameSite=Lax`;
      document.cookie = "tpp-session-alive=1; path=/; SameSite=Lax";
      // Go straight to the coach dashboard — it redirects pupils to
      // /pupil. Do not go via "/" (it was statically cached before).
      window.location.href = "/coach";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed. Check your email and password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card box-dark space-y-4">
      <h1 className="text-xl font-bold text-masters-800">Sign in to TPP</h1>
      {checkingSession ? (
        <p className="inline-flex items-center gap-2 text-sm text-slate-500">
          <Spinner />
          Signing you in…
        </p>
      ) : (
        <>
          <form onSubmit={onSubmit} className="space-y-3">
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input id="email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <input id="password" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={rememberMe}
            onChange={(e) => setRememberMe(e.target.checked)}
            className="h-4 w-4 accent-[#007e3f]"
          />
          Stay signed in
        </label>
        {!rememberMe ? (
          <p className="text-xs text-slate-500">
            Unticked, you&apos;ll be signed out when you close the browser.
          </p>
        ) : null}
        <div className="text-right">
          <Link href="/forgot-password" className="text-sm font-semibold text-masters-700 underline">Forgot password?</Link>
        </div>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? (
            <span className="inline-flex items-center gap-2">
              <Spinner />
              Signing in…
            </span>
          ) : (
            "Sign in"
          )}
        </button>
      </form>
      <p className="text-center text-sm text-slate-500">
        No account yet? <Link href="/sign-up" className="font-semibold text-masters-700 underline">Create one</Link>
      </p>
        </>
      )}
    </div>
  );
}
