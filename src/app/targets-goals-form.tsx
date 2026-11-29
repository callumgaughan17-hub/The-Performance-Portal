"use client";

import { useFormState } from "react-dom";
import {
  saveTargetsGoals,
  type TargetsGoalsResult,
} from "@/app/actions-stage2";
import { SavedNote } from "@/app/saved-note";
import { SubmitButton } from "@/app/submit-button";

export type TargetsGoalsValues = {
  current_handicap: number | null;
  goal_handicap: number | null;
  target_date: string | null;
  potential_note: string;
  focus: string;
};

/**
 * Targets & Goals form (Stage 11). useFormState so a failure shows
 * inline instead of crashing the page, and a success shows a
 * persistent SavedNote. Shared by the coach Combine page; the pupil
 * Combine page can reuse it with showPotentialNote={false} (pupils
 * do not edit the coach's potential note).
 */
export function TargetsGoalsForm(props: {
  pupilId: string;
  pupilLabel: string;
  goals: TargetsGoalsValues | null;
  showPotentialNote?: boolean;
}) {
  const [state, action] = useFormState<TargetsGoalsResult, FormData>(
    saveTargetsGoals,
    { ok: false },
  );
  return (
    <form action={action} className="card space-y-3">
      <h2 className="font-display text-xl text-masters-800">
        Targets &amp; Goals — {props.pupilLabel}
      </h2>
      <input type="hidden" name="pupil_id" value={props.pupilId} />
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="current-hcp">
            Current handicap
          </label>
          <input
            id="current-hcp"
            name="current_handicap"
            type="number"
            step="0.1"
            className="input"
            defaultValue={props.goals?.current_handicap ?? ""}
            placeholder="e.g. 18"
          />
        </div>
        <div>
          <label className="label" htmlFor="goal-hcp">
            Goal handicap
          </label>
          <input
            id="goal-hcp"
            name="goal_handicap"
            type="number"
            step="0.1"
            className="input"
            defaultValue={props.goals?.goal_handicap ?? ""}
            placeholder="e.g. 12"
          />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="target-date">
          Target date
        </label>
        <input
          id="target-date"
          name="target_date"
          type="date"
          className="input"
          defaultValue={props.goals?.target_date ?? ""}
        />
      </div>
      <div>
        <label className="label" htmlFor="focus">
          Current focus
        </label>
        <input
          id="focus"
          name="focus"
          className="input"
          defaultValue={props.goals?.focus ?? ""}
          placeholder="e.g. Approach 60–100y — biggest leak"
        />
      </div>
      {props.showPotentialNote !== false ? (
        <div>
          <label className="label" htmlFor="potential">
            Potential — coach&apos;s note
          </label>
          <textarea
            id="potential"
            name="potential_note"
            rows={2}
            className="input"
            defaultValue={props.goals?.potential_note ?? ""}
            placeholder="What you think this pupil can reach, and why."
          />
        </div>
      ) : null}
      {state.error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      <SubmitButton className="btn-primary" pendingLabel="Saving…">
        Save Targets &amp; Goals
      </SubmitButton>
      <SavedNote ok={state.ok} message="Targets & Goals saved." />
    </form>
  );
}
