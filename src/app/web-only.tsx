"use client";

import type { ReactNode } from "react";
import { useIsNativeApp } from "@/lib/native-app";

/**
 * Renders its children on the website only — never inside the native
 * iOS/Android app. Used for subscribe/upgrade links: memberships are
 * sold on the website via Stripe, and the store apps must not steer
 * users to external payment (Apple App Store guideline 3.1.1).
 *
 * `fallback` renders inside the app instead, for links that are still
 * useful without the upgrade wording (e.g. "See your plan").
 *
 * Renders nothing until after mount so the server render and the first
 * client render agree (the native check reads `window`).
 */
export function WebOnly({
  children,
  fallback = null,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { ready, native } = useIsNativeApp();
  if (!ready) return null;
  if (native) return <>{fallback}</>;
  return <>{children}</>;
}
