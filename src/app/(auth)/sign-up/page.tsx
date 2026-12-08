"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { LAUNCH_MONITORS } from "@/lib/launch-monitor";
import { Spinner } from "@/app/submit-button";

export default function SignUpPage() {
  const [role, setRole] = useState<"coach" | "pupil">("coach");
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("role") === "pupil") setRole("pupil");
    const code = params.get("code");
    if (code) setInviteCode(code);
  }, []);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [launchMonitor, setLaunchMonitor] = useState("trackman");
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    // A mistyped password at sign-up silently locks the new account
    // out (passwords are case-sensitive, single field, no re-type) —
    // refuse to create the account until both fields agree.
    if (password !== confirmPassword) {
      setError("Passwords don't match — please retype them.");
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const { data, error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          // Coaches pick their tracking system here — the profile
          // trigger stores it, and it scopes which tests and
          // leaderboard their pupils see. Pupils inherit their
          // coach's system when they join.
          data: {
            full_name: fullName,
            role,
            ...(role === "coach" ? { launch_monitor: launchMonitor } : {}),
          },
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (signUpError) throw signUpError;
      // Pupils who entered an invite code join their coach after
      // confirming their email — the code is remembered in localStorage
      // only on this device, and is consumed on first sign-in (/join).
      if (role === "pupil" && inviteCode.trim()) {
        window.localStorage.setItem("tpp-invite-code", inviteCode.trim().toUpperCase());
      }
      setDone(true);
      // If email confirmation is off in Supabase, the user is already
      // signed in — send them straight to their dashboard.
      if (data.session) {
        window.location.href = role === "coach" ? "/coach" : "/pupil";
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-up failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="card box-dark space-y-3">
        <h1 className="text-xl font-bold text-masters-800">Check your email</h1>
        <p className="text-sm text-slate-600">
          We&apos;ve sent a confirmation link to <strong>{email}</strong>.
          Tap it, then sign in. If you&apos;re a pupil joining a coach, use
          your invite code on the Join page after signing in.
        </p>
        <Link href="/sign-in" className="btn-primary">Go to sign in</Link>
      </div>
    );
  }

  return (
    <div className="card box-dark space-y-4">
      <h1 className="text-xl font-bold text-masters-800">Create your account</h1>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setRole("coach")}
          className={`rounded-xl border px-3 py-2 text-sm font-semibold ${role === "coach" ? "border-masters-600 bg-masters-600 text-white" : "border-slate-300 bg-white text-slate-700"}`}
        >
          I&apos;m a coach
        </button>
        <button
          type="button"
          onClick={() => setRole("pupil")}
          className={`rounded-xl border px-3 py-2 text-sm font-semibold ${role === "pupil" ? "border-masters-600 bg-masters-600 text-white" : "border-slate-300 bg-white text-slate-700"}`}
        >
          I&apos;m a pupil
        </button>
      </div>

      <form onSubmit={onSubmit} className="space-y-3">
        <div>
          <label className="label" htmlFor="full-name">Full name</label>
          <input id="full-name" className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} required autoComplete="name" />
        </div>
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input id="email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <input id="password" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
          <p className="mt-1 text-xs text-slate-500">At least 8 characters.</p>
        </div>
        <div>
          <label className="label" htmlFor="confirm-password">Confirm password</label>
          <input id="confirm-password" type="password" className="input" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
        </div>
        {role === "coach" && (
          <fieldset>
            <legend className="label">Which tracking system do you use?</legend>
            <div className="flex flex-wrap gap-2">
              {LAUNCH_MONITORS.map((m) => (
                <label
                  key={m.id}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold ${launchMonitor === m.id ? "border-masters-600 bg-masters-600 text-white" : "border-slate-300 bg-white text-slate-700"}`}
                >
                  <input
                    type="radio"
                    name="launch_monitor"
                    value={m.id}
                    checked={launchMonitor === m.id}
                    onChange={() => setLaunchMonitor(m.id)}
                    className="sr-only"
                  />
                  {m.label}
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Your Test Area and leaderboards show the tests for this
              system, so scores from different monitors never mix. You
              can change it later in Settings.
            </p>
          </fieldset>
        )}
        {role === "pupil" && (
          <div>
            <label className="label" htmlFor="invite-code">Invite code (optional now — you can join later)</label>
            <input id="invite-code" className="input uppercase" value={inviteCode} onChange={(e) => setInviteCode(e.target.value)} placeholder="TPP-XXXXXX" autoComplete="off" />
          </div>
        )}
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? (
            <span className="inline-flex items-center gap-2">
              <Spinner />
              Creating account…
            </span>
          ) : (
            "Create account"
          )}
        </button>
        <p className="text-center text-xs text-slate-500">
          By signing up you agree to our{" "}
          <Link href="/privacy" className="font-semibold text-masters-700 underline">Privacy notice</Link>.
        </p>
      </form>

      <p className="text-center text-sm text-slate-500">
        {role === "coach"
          ? "Coaches are free in the beta. Founders Callum and Richard Law are free forever."
          : "Pupils start on Free. Paid is £14.99/month — upgrade any time from your plan page (Stripe test mode, no real money moves)."}{" "}
        Already have an account? <Link href="/sign-in" className="font-semibold text-masters-700 underline">Sign in</Link>
      </p>
    </div>
  );
}
