"use client";

import { useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export default function SignInPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [debug, setDebug] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDebug(null);
    setBusy(true);
    try {
      const supabase = createClient();
      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) throw signInError;
      // Diagnostic: check the client session before redirecting, so we
      // can tell whether the session exists in the browser at all.
      const { data: sessionData } = await supabase.auth.getSession();
      const sessionUser = sessionData.session?.user?.email ?? "none";
      const hasCookie = document.cookie.includes("sb-");
      setDebug(`Signed in as ${data.user?.email ?? "?"}. Session user: ${sessionUser}. Cookie present: ${hasCookie ? "yes" : "no"}. Going to /coach in 3s…`);
      setTimeout(() => {
        window.location.href = "/coach";
      }, 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed. Check your email and password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card space-y-4">
      <h1 className="text-xl font-bold text-masters-800">Sign in to TPP</h1>
      <form onSubmit={onSubmit} className="space-y-3">
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input id="email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <input id="password" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
        </div>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {debug && <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{debug}</p>}
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className="text-center text-sm text-slate-500">
        No account yet? <Link href="/sign-up" className="font-semibold text-masters-700 underline">Create one</Link>
      </p>
    </div>
  );
}
