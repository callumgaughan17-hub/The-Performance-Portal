"use client";

import { useState } from "react";
import { useFormState } from "react-dom";
import { YARDAGES } from "@/lib/combine";
import { TEST_SOURCES, type TestSourceId } from "@/lib/launch-monitor";
import {
  saveManualCombineAsPupil,
  type ManualCombineSave,
} from "@/app/actions-stage2";
import { SubmitButton } from "@/app/submit-button";
import { SavedNote } from "@/app/saved-note";

/**
 * Manual test entry for pupils (Stage 11) — the pupil-side port
 * of the coach manual form on /coach/test-area. Same fields, same
 * validation messages: test system, test date, total score,
 * distance from pin by yardage, drive numbers and SG-style
 * figures. The Trackman link import and the CSV import on the same
 * page stay as the other two routes in; this form is the fallback
 * when there is no link or file.
 */
function ManualCombineFormInner({
  pupilId,
  defaultSource,
  bare = false,
  onReset,
}: {
  pupilId: string;
  defaultSource: TestSourceId;
  bare?: boolean;
  onReset: () => void;
}) {
  const [state, action] = useFormState<ManualCombineSave, FormData>(
    saveManualCombineAsPupil,
    { ok: false },
  );

  return (
    <form
      action={action}
      className={bare ? "space-y-3" : "card box-dark space-y-3"}
    >
      {bare ? null : (
        <h2 className="font-display text-xl text-masters-800">
          Add a test by hand
        </h2>
      )}
      <p className="text-sm text-slate-500">
        Or paste the Trackman link above and the numbers fill
        themselves in. This form is the fallback when there is
        no link.
      </p>
      <input type="hidden" name="pupil_id" value={pupilId} />
      <div>
        <label className="label" htmlFor="test-source">Test system</label>
        <select
          id="test-source"
          name="source"
          className="input"
          defaultValue={defaultSource}
        >
          {TEST_SOURCES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-slate-500">
          Trackman Combine and FlightScope score 0–100; SkyTrak uses Dynamic Handicap
          (lower is better); Foresight and mixed systems use the TPP Skills Test score.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="test-date">Test date</label>
          <input id="test-date" name="test_date" type="date" className="input" required />
        </div>
        <div>
          <label className="label" htmlFor="total-score">Total score</label>
          <input id="total-score" name="total_score" type="number" step="0.1" className="input" required placeholder="e.g. 63" />
        </div>
      </div>
      <div>
        <p className="label">Distance from pin, by yardage (yards — leave blank if unknown)</p>
        <div className="grid grid-cols-3 gap-2">
          {YARDAGES.map((y) => (
            <label key={y} className="block text-xs font-medium text-slate-600">
              {y === "Driver" ? "Driver" : `${y} yds`}
              <input name={`yard_${y}`} type="number" step="0.1" className="input mt-1" placeholder="—" />
            </label>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="drive-distance">Drive distance (yds)</label>
          <input id="drive-distance" name="drive_distance" type="number" step="0.1" className="input" />
        </div>
        <div>
          <label className="label" htmlFor="drive-offline">Drive offline (yds)</label>
          <input id="drive-offline" name="drive_offline" type="number" step="0.1" className="input" />
        </div>
      </div>
      <div>
        <p className="label">Strokes Gained-style (from your tracking system — leave 0 if unknown)</p>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs font-medium text-slate-600">
            Driving
            <input name="sg_driving" type="number" step="0.1" className="input mt-1" placeholder="0" />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Approach 120–180y
            <input name="sg_approach_long" type="number" step="0.1" className="input mt-1" placeholder="0" />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Approach 60–100y
            <input name="sg_approach_short" type="number" step="0.1" className="input mt-1" placeholder="0" />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Short game
            <input name="sg_short_game" type="number" step="0.1" className="input mt-1" placeholder="0" />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Putting (by hand — or take the putting test below)
            <input name="sg_putting" type="number" step="0.1" className="input mt-1" placeholder="—" />
          </label>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Labelled “Strokes Gained-style” in the app — these are
          from test data, not official on-course Strokes Gained.
        </p>
      </div>
      {state.error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
      ) : null}
      <SavedNote
        ok={state.ok}
        message={
          state.savedDate
            ? `Test from ${state.savedDate} saved — it shows in your test history above.`
            : "Test saved — it shows in your test history above."
        }
      />
      <SubmitButton className="btn-primary" pendingLabel="Saving test…">
        Save test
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

export default function ManualCombineForm({
  pupilId,
  defaultSource = "trackman",
  /** Inside a SettingsSection the box is the card and the heading,
      so the form renders bare (no .card wrapper, no own heading).
      Default off — every other caller keeps the card. */
  bare = false,
}: {
  pupilId: string;
  defaultSource?: TestSourceId;
  bare?: boolean;
}) {
  // Remount the inner form after a save, so the success box clears
  // and the fields empty for the next test (same pattern as
  // PracticeLogForm).
  const [formKey, setFormKey] = useState(0);
  return (
    <ManualCombineFormInner
      key={formKey}
      pupilId={pupilId}
      defaultSource={defaultSource}
      bare={bare}
      onReset={() => setFormKey((k) => k + 1)}
    />
  );
}
