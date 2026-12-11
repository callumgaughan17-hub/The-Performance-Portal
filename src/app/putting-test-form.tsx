"use client";

import { useState } from "react";
import { useFormState } from "react-dom";
import {
  PUTTING_TEST_DISTANCES,
  PUTTING_TEST_PUTTS_PER_DISTANCE,
} from "@/lib/strokes-gained";
import {
  addPuttingTest,
  savePuttingTestAsPupil,
  type PuttingTestSave,
} from "@/app/actions-stage2";
import { SubmitButton } from "@/app/submit-button";
import { SavedNote } from "@/app/saved-note";

/**
 * Add a putting test by hand — foot by foot, 5 putts at each of
 * 3/5/8/10/15/20 ft, makes recorded per distance. The coach form
 * posts to addPuttingTest directly (like the coach Combine form);
 * the pupil form uses the result-object action (like the pupil
 * Combine form). The SG figures are worked out from the makes —
 * nothing else to enter.
 */
function PuttingFields({
  pupilLabel,
  defaultDate,
  existingMakes,
}: {
  pupilLabel: string;
  defaultDate?: string;
  existingMakes?: Record<number, number> | null;
}) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="putting-test-date">Test date</label>
          <input id="putting-test-date" name="test_date" type="date" className="input" required defaultValue={defaultDate ?? ""} />
        </div>
        <div>
          <p className="label">Total</p>
          <p className="input flex items-center bg-slate-50 text-slate-600">
            30 putts — 5 at each distance
          </p>
        </div>
      </div>
      <div>
        <p className="label">
          Makes out of {PUTTING_TEST_PUTTS_PER_DISTANCE} — a miss counts as 2 putts (the putt + the tap-in)
        </p>
        <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
          {PUTTING_TEST_DISTANCES.map((d) => (
            <label key={d} className="block text-xs font-medium text-slate-600">
              {d} ft
              <input
                name={`makes_${d}`}
                type="number"
                inputMode="numeric"
                min={0}
                max={PUTTING_TEST_PUTTS_PER_DISTANCE}
                className="input mt-1 text-center"
                placeholder="0–5"
                required
                defaultValue={existingMakes?.[d] ?? ""}
              />
            </label>
          ))}
        </div>
      </div>
      <p className="text-xs text-slate-500">
        Strokes gained is worked out from the makes against
        Broadie&apos;s expected putts from each distance — a made
        3-footer is nearly a given, a made 20-footer is worth
        almost a full stroke. The figure is estimated: it comes
        from a 5-putt sample at each distance, not a full round.
      </p>
    </>
  );
}

function PuttingTestFormCoach({
  pupilId,
  pupilLabel,
  bare = false,
  sessionTestId,
  defaultDate,
  existingMakes,
}: {
  pupilId: string;
  pupilLabel: string;
  /** Group-session cell this save belongs to, when in a session. */
  sessionTestId?: number;
  defaultDate?: string;
  existingMakes?: Record<number, number> | null;
  /** Inside a SettingsSection the box is the card and the heading,
      so the form renders bare (no .card wrapper, no own heading).
      Default off — every other caller keeps the card. */
  bare?: boolean;
}) {
  return (
    <form action={addPuttingTest} className={bare ? "space-y-3" : "card box-dark space-y-3"}>
      {bare ? null : (
        <h2 className="font-display text-xl text-masters-800">
          Add a putting test — {pupilLabel}
        </h2>
      )}
      <p className="text-sm text-slate-500">
        Foot by foot, 3 to 20 feet. Five putts at each distance, on
        the practice green.
      </p>
      <input type="hidden" name="pupil_id" value={pupilId} />
      {sessionTestId != null ? (
        <input type="hidden" name="session_test_id" value={sessionTestId} />
      ) : null}
      <PuttingFields
        pupilLabel={pupilLabel}
        defaultDate={defaultDate}
        existingMakes={existingMakes}
      />
      <SubmitButton className="btn-primary" pendingLabel="Saving test…">
        {existingMakes ? "Save changes" : "Save putting test"}
      </SubmitButton>
    </form>
  );
}

function PuttingTestFormPupilInner({
  pupilId,
  bare = false,
  onReset,
}: {
  pupilId: string;
  bare?: boolean;
  onReset: () => void;
}) {
  const [state, action] = useFormState<PuttingTestSave, FormData>(
    savePuttingTestAsPupil,
    { ok: false },
  );
  return (
    <form action={action} className={bare ? "space-y-3" : "card box-dark space-y-3"}>
      {bare ? null : (
        <h2 className="font-display text-xl text-masters-800">
          Add a putting test by hand
        </h2>
      )}
      <p className="text-sm text-slate-500">
        Foot by foot, 3 to 20 feet. Five putts at each distance, on
        the practice green.
      </p>
      <input type="hidden" name="pupil_id" value={pupilId} />
      <PuttingFields pupilLabel="you" />
      {state.error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
      ) : null}
      <SavedNote
        ok={state.ok}
        message={
          state.savedDate
            ? `Putting test from ${state.savedDate} saved — it shows in your putting history below.`
            : "Putting test saved — it shows in your putting history below."
        }
      />
      <SubmitButton className="btn-primary" pendingLabel="Saving test…">
        Save putting test
      </SubmitButton>
      {state.ok ? (
        <button
          type="button"
          onClick={onReset}
          className="btn-secondary w-auto px-4 py-2"
        >
          Add another test
        </button>
      ) : null}
    </form>
  );
}

export default function PuttingTestForm({
  pupilId,
  pupilLabel,
  asCoach,
  sessionTestId,
  defaultDate,
  existingMakes,
  /** Inside a SettingsSection the box is the card and the heading —
      see the inner forms. Default off. */
  bare = false,
}: {
  pupilId: string;
  pupilLabel: string;
  /** Coach form posts directly; pupil form uses the result action. */
  asCoach: boolean;
  sessionTestId?: number;
  defaultDate?: string;
  existingMakes?: Record<number, number> | null;
  bare?: boolean;
}) {
  // Remount the pupil form after a save, so the success box clears
  // and the fields empty for the next test (same pattern as the
  // Combine manual form).
  const [formKey, setFormKey] = useState(0);
  if (asCoach) {
    return (
      <PuttingTestFormCoach
        pupilId={pupilId}
        pupilLabel={pupilLabel}
        bare={bare}
        sessionTestId={sessionTestId}
        defaultDate={defaultDate}
        existingMakes={existingMakes}
      />
    );
  }
  return (
    <PuttingTestFormPupilInner
      key={formKey}
      pupilId={pupilId}
      bare={bare}
      onReset={() => setFormKey((k) => k + 1)}
    />
  );
}
