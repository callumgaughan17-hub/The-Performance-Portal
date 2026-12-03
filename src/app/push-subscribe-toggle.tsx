"use client";

/**
 * Push notifications toggle (2026-12-03) — web push, one device
 * at a time. Subscribes this browser via the service worker's
 * pushManager and saves the subscription with POST
 * /api/push/subscribe; unsubscribing removes it server-side too.
 *
 * Renders nothing when this browser can't do push at all. On
 * iPhone push only works for the app installed to the home screen
 * (iOS 16.4+) — the hint below says so.
 */
import { useEffect, useState } from "react";

type PushState =
  | "checking"
  | "unsupported"
  | "not-configured"
  | "denied"
  | "off"
  | "on"
  | "busy"
  | "error";

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const safe = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(safe);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export default function PushSubscribeToggle() {
  const [state, setState] = useState<PushState>("checking");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!PUBLIC_KEY) {
      setState("not-configured");
      return;
    }
    if (
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      setState("unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setState("denied");
      return;
    }
    let cancelled = false;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => {
        if (!cancelled) setState(sub ? "on" : "off");
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function enable() {
    setState("busy");
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(PUBLIC_KEY),
      });
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      });
      if (!res.ok) throw new Error(`subscribe failed: ${res.status}`);
      setState("on");
    } catch (err) {
      console.error("push subscribe failed:", err);
      setState("error");
      setMessage("Couldn't turn notifications on — try again.");
    }
  }

  async function disable() {
    setState("busy");
    setMessage(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/unsubscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
      }
      setState("off");
    } catch (err) {
      console.error("push unsubscribe failed:", err);
      setState("error");
      setMessage("Couldn't turn notifications off — try again.");
    }
  }

  if (state === "checking" || state === "unsupported") return null;

  if (state === "not-configured") {
    return (
      <p className="text-sm text-slate-500">
        Push notifications are being set up — check back soon.
      </p>
    );
  }

  if (state === "denied") {
    return (
      <p className="text-sm text-slate-600">
        Notifications are blocked for this site in your browser or app
        settings — allow them there to turn push notifications on.
      </p>
    );
  }

  const checked = state === "on";
  return (
    <div className="space-y-1">
      <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
        <input
          type="checkbox"
          checked={checked}
          disabled={state === "busy"}
          onChange={() => {
            if (checked) void disable();
            else void enable();
          }}
        />
        Push notifications on this device
      </label>
      <p className="text-xs text-slate-500">
        Get a notification when something happens — a message, a lesson
        note, a lesson reminder. On iPhone, install the app to your home
        screen first — push only works for the installed app.
      </p>
      {message ? (
        <p className="text-xs font-semibold text-red-600">{message}</p>
      ) : null}
    </div>
  );
}
