"use client";

/**
 * Shared persistent "Saved!" confirmation (Stage 11).
 *
 * Renders a green confirmation box when `ok` is true and stays
 * visible until the form is submitted again or the page changes —
 * it never auto-dismisses. Use with useFormState result objects
 * ({ ok: boolean; ... }): render <SavedNote ok={state.ok}
 * message="..." /> under the submit button, and render the
 * action's error separately when state.ok is false.
 *
 * Same visual language as the practice-log success panel
 * (src/app/practice-log-form.tsx).
 */
export function SavedNote({
  ok,
  message,
}: {
  ok: boolean;
  /** What was saved, e.g. "Feedback sent." */
  message: string;
}) {
  if (!ok) return null;
  return (
    <p
      role="status"
      className="rounded-xl bg-masters-50 px-4 py-3 text-sm font-semibold text-masters-800"
    >
      ✓ Saved! {message}
    </p>
  );
}
