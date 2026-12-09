"use client";

import { useEffect, useState } from "react";

/**
 * Native-app detection for the Capacitor wrapper.
 *
 * The iOS/Android apps load the live site in a Capacitor WebView, and the
 * native runtime injects `window.Capacitor` into the page. On the plain
 * website (and in the PWA) there is no such object, so this is false.
 *
 * Why it matters: memberships (£14.99 pupil Paid, £39.99 coach plan) are
 * sold on the website via Stripe only — never in-app. Apple bans steering
 * to external payment, so every subscribe/upgrade call-to-action is hidden
 * inside the native app (see src/app/web-only.tsx and the button
 * components in src/app/pupil/plan/plan-actions.tsx and
 * src/app/coach/billing-actions.tsx). Lesson/package purchases stay
 * available everywhere: those are real-world coaching services, paid to
 * the coach through Stripe Connect, not digital subscriptions.
 *
 * The hook renders nothing until after mount on purpose: the check reads
 * `window`, which does not exist during server rendering, so the first
 * render must match the server (web) and only then switch. That also
 * means a subscribe button never flashes on screen inside the app.
 */
export function isNativeApp(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (
    window as unknown as {
      Capacitor?: {
        isNativePlatform?: () => boolean;
        getPlatform?: () => string;
      };
    }
  ).Capacitor;
  if (!cap) return false;
  if (typeof cap.isNativePlatform === "function") {
    return cap.isNativePlatform();
  }
  if (typeof cap.getPlatform === "function") {
    return cap.getPlatform() !== "web";
  }
  return false;
}

export function useIsNativeApp(): { ready: boolean; native: boolean } {
  const [ready, setReady] = useState(false);
  const [native, setNative] = useState(false);
  useEffect(() => {
    setNative(isNativeApp());
    setReady(true);
  }, []);
  return { ready, native };
}
