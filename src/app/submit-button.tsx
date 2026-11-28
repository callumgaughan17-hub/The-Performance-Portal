"use client";

import { useFormStatus } from "react-dom";

/**
 * Shared loading indicators for every button that does server work.
 *
 * Added 2026-11-28: tapping a button used to show nothing while the
 * server action ran — a successful save just quietly reloaded, and a
 * slow one looked dead (and a double-tap could re-submit, e.g. book
 * the same lesson slot twice). Every submit button in the app now
 * shows a spinner + "Working…" label and disables itself while its
 * form is pending.
 *
 * Two pieces:
 *  - SubmitButton: for <form action={serverAction}> forms. It reads
 *    useFormStatus, so it only spins for the form it sits in.
 *  - Spinner: for client-side forms that already track their own
 *    `busy` state (sign-in, sign-up, join, swing upload) — render
 *    it next to the busy label.
 */

export function Spinner({ className }: { className?: string }) {
  return (
    <svg
      className={`h-4 w-4 animate-spin ${className ?? ""}`}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
      />
    </svg>
  );
}

export function SubmitButton({
  children,
  pendingLabel,
  className,
  disabled,
  type,
}: {
  children: React.ReactNode;
  /** Label shown while the form is running. Defaults to "Working…". */
  pendingLabel?: string;
  className?: string;
  /** Extra disable condition on top of pending (e.g. no credits left). */
  disabled?: boolean;
  type?: "submit" | "button" | "reset";
}) {
  const { pending } = useFormStatus();
  const isDisabled = disabled || pending;
  return (
    <button
      type={type ?? "submit"}
      disabled={isDisabled}
      aria-disabled={isDisabled}
      className={className}
    >
      {pending ? (
        <span className="inline-flex items-center gap-2">
          <Spinner />
          {pendingLabel ?? "Working…"}
        </span>
      ) : (
        children
      )}
    </button>
  );
}
