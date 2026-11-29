"use client";

import { useFormState } from "react-dom";
import { SavedNote } from "@/app/saved-note";

/**
 * Shared wrapper for small server-action forms (Stage 11).
 *
 * The Stage 3 booking actions (and others) return result objects
 * ({ ok, error }) instead of throwing, so a failure shows inline
 * instead of crashing the page with Next.js "Application error".
 * A plain `<form action={serverAction}>` cannot display that
 * result — the action's return type is not even assignable to a
 * form action — so small forms use this wrapper: it wires the
 * action through useFormState, shows the error inline in the same
 * red box other forms use, and optionally shows a persistent
 * SavedNote on success.
 *
 * For one-button row actions (cancel, complete, unblock, toggle,
 * buy) pass no savedMessage — the row itself changing state is
 * the confirmation. For settings forms pass a short message.
 */
export type ActionFormResult = {
  ok: boolean;
  error?: string;
};

export function ActionForm({
  action,
  children,
  className,
  savedMessage,
}: {
  action: (
    prev: ActionFormResult,
    fd: FormData,
  ) => Promise<ActionFormResult>;
  children: React.ReactNode;
  className?: string;
  /** Shown persistently on success, e.g. "Availability saved." */
  savedMessage?: string;
}) {
  const [state, dispatch] = useFormState(action, { ok: false });
  return (
    <form action={dispatch} className={className}>
      {children}
      {state.error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      {savedMessage ? <SavedNote ok={state.ok} message={savedMessage} /> : null}
    </form>
  );
}
