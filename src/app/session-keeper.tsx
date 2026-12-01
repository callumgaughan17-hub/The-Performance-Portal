"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Keeps the login alive. The access token lasts 1 hour and nothing
 * on the dashboards refreshed it proactively, so the first request
 * after the hour had to refresh — and the dashboard's prefetches
 * fired a dozen of those refreshes at once, which Supabase's
 * reuse detection read as a stolen token and revoked the session.
 * This client refreshes the token before it expires (and every
 * 30 minutes as a backstop for throttled background timers), so
 * the server almost never sees an expired token. Mounted once in
 * the root layout for signed-in users.
 */
export default function SessionKeeper() {
  useEffect(() => {
    const supabase = createClient();
    // Start the client's auto-refresh timer, and refresh right
    // away if the token is already stale (single-flighted across
    // tabs by the client's navigator lock).
    supabase.auth.getSession();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {});
    const interval = setInterval(() => {
      supabase.auth.getSession();
    }, 30 * 60 * 1000);
    return () => {
      clearInterval(interval);
      subscription.unsubscribe();
    };
  }, []);
  return null;
}
