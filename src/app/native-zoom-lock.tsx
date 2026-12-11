"use client";

import { useEffect } from "react";
import { isNativeApp } from "@/lib/native-app";

/**
 * Inside the native app only: lock page pinch-zoom so every page
 * stays framed at device width, the way it was designed. The
 * website keeps normal browser zoom. The swing video player's
 * own built-in zoom is a CSS transform and is unaffected.
 */
export default function NativeZoomLock() {
  useEffect(() => {
    if (!isNativeApp()) return;
    const meta = document.querySelector('meta[name="viewport"]');
    if (!meta) return;
    const original = meta.getAttribute("content") ?? "";
    const parts = original
      .split(",")
      .map((p) => p.trim())
      .filter(
        (p) =>
          p &&
          !p.startsWith("maximum-scale") &&
          !p.startsWith("user-scalable"),
      );
    parts.push("maximum-scale=1", "user-scalable=no");
    meta.setAttribute("content", parts.join(", "));
    return () => meta.setAttribute("content", original);
  }, []);
  return null;
}
