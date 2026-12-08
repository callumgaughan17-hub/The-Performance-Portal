"use client";

import { useFormState } from "react-dom";
import { assignDrill } from "@/app/actions-stage2";
import { SavedNote } from "@/app/saved-note";
import { SubmitButton } from "@/app/submit-button";

/**
 * Assign a drill to a pupil for this week (Stage 11). useFormState
 * so a failure (e.g. a non-basic drill for a Free pupil) shows
 * inline instead of crashing the page, and a success shows a
 * persistent SavedNote.
 */
export function AssignDrillForm(props: {
  pupils: {
    id: string;
    full_name: string | null;
    email: string;
    pupil_tier?: string | null;
  }[];
  drills: { id: number; title: string; is_basic?: boolean | null }[];
  /** Inside a SettingsSection the box is the card and the heading,
      so the form renders bare (no .card wrapper, no own heading).
      Default off — every other caller keeps the card. */
  bare?: boolean;
}) {
  const [state, action] = useFormState<{ ok: boolean; error?: string }, FormData>(
    assignDrill,
    { ok: false },
  );
  return (
    <form action={action} className={props.bare ? "space-y-3" : "card box-dark space-y-3"}>
      {props.bare ? null : (
        <h2 className="font-display text-xl text-masters-800">Assign a drill</h2>
      )}
      <div>
        <label className="label" htmlFor="assign-pupil">
          Pupil
        </label>
        <select id="assign-pupil" name="pupil_id" className="input" required>
          {props.pupils.map((p) => (
            <option key={p.id} value={p.id}>
              {p.full_name ?? p.email} ({p.pupil_tier === "paid" ? "Paid" : "Free"})
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="assign-drill">
          Drill
        </label>
        <select id="assign-drill" name="drill_id" className="input" required>
          {props.drills.map((d) => (
            <option key={d.id} value={d.id}>
              {d.title}
              {d.is_basic ? " ★ basic" : ""}
            </option>
          ))}
        </select>
      </div>
      <p className="text-xs text-slate-500">
        Free-plan pupils can only be assigned the 5 basic drills — the full
        library is Paid (£14.99/month).
      </p>
      {state.error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      <SubmitButton className="btn-primary" pendingLabel="Assigning…">
        Assign drill for this week
      </SubmitButton>
      <SavedNote ok={state.ok} message="Drill assigned." />
    </form>
  );
}
