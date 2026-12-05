"use client";

/**
 * Push enable prompt (2026-12-05) — the "auto" in auto-enable.
 *
 * A browser can never silently turn push on: the user always has
 * to allow it once (Notification.requestPermission). So instead of
 * making people find the toggle in Settings, the dashboard asks
 * them itself the first time they sign in on a device that has no
 * subscription yet — one tap on "Turn on notifications" runs the
 * same subscribe flow as the Settings toggle (permission prompt,
 * then save the subscription server-side). It only ever appears
 * when push is actually possible on this device and the user has
 * not already decided: it stays hidden when push is unsupported,
 * when permission was already denied, and for 7 days after the
 * user taps "Not now" (localStorage snooze, per account on the
 * device, so one account dismissing it never silences another).
 *
 * Renders nothing while checking, and nothing at all when there
 * is nothing to ask.
 */
import { useEffect, useState } from "react";

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
/** Snooze is per account on this device: one account tapping "Not
 * now" on a shared device must not silence the prompt for another
 * account signing in on the same browser. */
const snoozeKey = (userId: string) =>
  `tpp-push-prompt-snoozed-until:${userId}`;
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const safe = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(safe);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

type PromptState = "checking" | "hidden" | "show" | "busy" | "error";

export default function PushEnablePrompt({
  role,
  userId,
}: {
  /** Tailors the one-line pitch: a coach hears about pupils, a pupil about their coach. */
  role: "coach" | "pupil";
  /** Signed-in user id — the "Not now" snooze is stored per account. */
  userId: string;
}) {
  const [state, setState] = useState<PromptState>("checking");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!PUBLIC_KEY) {
      setState("hidden");
      return;
    }
    if (
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      setState("hidden");
      return;
    }
    // Already decided — granted means the toggle in Settings is
    // the control from here; denied means the browser will not
    // ask again, so there is nothing to offer.
    if (Notification.permission === "denied") {
      setState("hidden");
      return;
    }
    // Snoozed after "Not now" — ask again once the week is up.
    try {
      const snoozedUntil = Number(
        window.localStorage.getItem(snoozeKey(userId)) ?? 0,
      );
      if (snoozedUntil > Date.now()) {
        setState("hidden");
        return;
      }
    } catch {
      // localStorage unavailable — just ask; nothing breaks.
    }
    let cancelled = false;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => {
        if (!cancelled) setState(sub ? "hidden" : "show");
      })
      .catch(() => {
        if (!cancelled) setState("hidden");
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
      if (permission === "denied") {
        // The browser will not ask again, so there is nothing left
        // to offer here.
        setState("hidden");
        return;
      }
      if (permission !== "granted") {
        // The box was closed without choosing — stay visible with a
        // hint, so the tap doesn't look like it worked and then
        // un-work on the next visit.
        setState("show");
        setMessage(
          "The permission box closed without an answer — tap again when you're ready.",
        );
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
      if (!res.ok) {
        // Don't leave an orphaned browser subscription the server
        // knows nothing about — remove it so the next attempt
        // starts clean (same as the Settings toggle).
        await sub.unsubscribe().catch(() => undefined);
        throw new Error(`subscribe failed: ${res.status}`);
      }
      setState("hidden");
    } catch (err) {
      console.error("push subscribe failed:", err);
      setState("error");
      setMessage(
        "Couldn't turn notifications on — on iPhone, install the app to your home screen first, then try again.",
      );
    }
  }

  function dismiss() {
    try {
      window.localStorage.setItem(
        snoozeKey(userId),
        String(Date.now() + SNOOZE_MS),
      );
    } catch {
      // localStorage unavailable — hiding for this visit is enough.
    }
    setState("hidden");
  }

  if (state === "checking" || state === "hidden") return null;

  return (
    <section className="rounded-xl border border-gold-bright bg-gold-soft px-4 py-3">
      <p className="text-sm font-bold text-masters-800">
        Turn on notifications
      </p>
      <p className="mt-1 text-sm text-slate-600">
        {role === "coach"
          ? "Get told straight away when a pupil messages you, books a lesson, or finishes their drills — no need to keep checking the app."
          : "Get told straight away when your coach messages you, leaves feedback, or a lesson is coming up — no need to keep checking the app."}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void enable()}
          disabled={state === "busy"}
          className="btn-green rounded-xl px-3 py-2 text-sm font-semibold text-gold-bright disabled:opacity-60"
        >
          {state === "busy" ? "Turning on…" : "Turn on notifications"}
        </button>
        <button
          type="button"
          onClick={dismiss}
          disabled={state === "busy"}
          className="text-sm font-semibold text-slate-500 underline underline-offset-2 hover:text-masters-700 disabled:opacity-60"
        >
          Not now
        </button>
      </div>
      {message ? (
        <p
          className={`mt-2 text-xs font-semibold ${state === "error" ? "text-red-600" : "text-slate-600"}`}
        >
          {message}
        </p>
      ) : null}
    </section>
  );
}
