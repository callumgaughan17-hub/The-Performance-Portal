"use client";

import { useCallback, useEffect, useRef } from "react";
import { useFormState } from "react-dom";
import {
  saveTargetsGoals,
  type TargetsGoalsResult,
} from "@/app/actions-stage2";
import { SavedNote } from "@/app/saved-note";
import { SubmitButton } from "@/app/submit-button";

/**
 * A textarea that grows taller as text is typed (and shrinks back
 * when text is deleted), so long text is never cut off sideways
 * the way a single-line input cuts it off. Resizes on mount too,
 * so an existing long value shows in full when the page loads.
 * Height is capped so a very long entry scrolls instead of
 * growing without limit. Pure JS sizing (no `field-sizing:
 * content`) so it works in Safari on iPhone inside the PWA.
 * Re-measures when the field becomes visible again: inside a
 * collapsed box the field is display:none, so a mount-time
 * measure reads 0 and the box must be re-measured on open.
 */
const AUTOGROW_MAX_PX = 320;

function AutoGrowTextarea(
  props: React.TextareaHTMLAttributes<HTMLTextAreaElement>,
) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const resize = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    // While the box is closed the field is display:none and
    // scrollHeight reads 0 — skip until it is laid out again.
    if (el.offsetParent === null) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, AUTOGROW_MAX_PX)}px`;
    el.style.overflowY =
      el.scrollHeight > AUTOGROW_MAX_PX ? "auto" : "hidden";
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    resize();
    // Going from display:none to laid out changes the element's
    // size, which fires this — so opening the box re-measures.
    const observer = new ResizeObserver(() => resize());
    observer.observe(el);
    return () => observer.disconnect();
  }, [resize]);
  const { onInput, style, ...rest } = props;
  return (
    <textarea
      {...rest}
      ref={ref}
      rows={2}
      onInput={(e) => {
        resize();
        onInput?.(e);
      }}
      style={{ resize: "none", ...style }}
    />
  );
}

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
  /** Inside a SettingsSection the box is the card and the heading,
      so the form renders bare (no .card wrapper, no own heading).
      Default off — every other caller keeps the card. */
  bare?: boolean;
}) {
  const [state, action] = useFormState<TargetsGoalsResult, FormData>(
    saveTargetsGoals,
    { ok: false },
  );
  return (
    <form action={action} className={props.bare ? "space-y-3" : "card box-dark space-y-3"}>
      {props.bare ? null : (
        <h2 className="font-display text-xl text-masters-800">
          Targets &amp; Goals — {props.pupilLabel}
        </h2>
      )}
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
        <AutoGrowTextarea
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
          <AutoGrowTextarea
            id="potential"
            name="potential_note"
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
