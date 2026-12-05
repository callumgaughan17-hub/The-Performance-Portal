"use client";

import { useState } from "react";
import { useFormState } from "react-dom";
import { logPractice, type Stage6Result } from "@/app/actions-stage6";
import { SubmitButton } from "@/app/submit-button";
import { PRACTICE_FEELS } from "@/lib/practice";

/**
 * Log a practice session — drill (or "General practice"), date,
 * reps, how it felt, score/result, optional note. Mirrors the Muse
 * prototype's form, including "also tick this drill off for the
 * week" when the chosen drill is an uncompleted assignment.
 */
export default function PracticeLogForm({
  pupilId,
  pupilLabel,
  drills,
  uncompletedDrillIds,
  /** Inside a SettingsSection the box is the card and the heading,
      so the form renders bare (no .card wrapper, no own heading).
      Default off — every other caller keeps the card. */
  bare = false,
}: {
  pupilId: string;
  pupilLabel: string;
  drills: { id: number; title: string; is_basic: boolean }[];
  /** Drill ids the pupil has assigned but not ticked off this week. */
  uncompletedDrillIds: number[];
  bare?: boolean;
}) {
  // Remount the inner form after a save, so the success box clears.
  const [formKey, setFormKey] = useState(0);
  return (
    <PracticeLogFormInner
      key={formKey}
      pupilId={pupilId}
      pupilLabel={pupilLabel}
      drills={drills}
      uncompletedDrillIds={uncompletedDrillIds}
      bare={bare}
      onReset={() => setFormKey((k) => k + 1)}
    />
  );
}

function PracticeLogFormInner({
  pupilId,
  pupilLabel,
  drills,
  uncompletedDrillIds,
  bare = false,
  onReset,
}: {
  pupilId: string;
  pupilLabel: string;
  drills: { id: number; title: string; is_basic: boolean }[];
  uncompletedDrillIds: number[];
  bare?: boolean;
  onReset: () => void;
}) {
  const [state, action] = useFormState<Stage6Result, FormData>(logPractice, {
    ok: false,
  });
  const [drillId, setDrillId] = useState("");
  const canTickOff =
    drillId !== "" && uncompletedDrillIds.includes(Number(drillId));

  if (state.ok) {
    return (
      <div className="rounded-xl bg-masters-50 px-4 py-3 text-sm text-masters-800">
        <p className="font-semibold">
          Practice logged for {pupilLabel}
          {state.savedLabel ? ` — ${state.savedLabel}` : ""}.
        </p>
        <p className="mt-1">It shows in the history below, and the streak is updated.</p>
        <button type="button" onClick={onReset} className="btn-secondary mt-3 w-auto px-4 py-2">
          Log another session
        </button>
      </div>
    );
  }

  return (
    <form action={action} className={bare ? "space-y-3" : "card box-dark space-y-3"}>
      {bare ? null : (
        <h2 className="font-display text-xl text-masters-800">
          Log a practice session — {pupilLabel}
        </h2>
      )}
      <input type="hidden" name="pupil_id" value={pupilId} />
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="log-drill">Drill</label>
          <select
            id="log-drill"
            name="drill_id"
            className="input"
            value={drillId}
            onChange={(e) => setDrillId(e.target.value)}
          >
            <option value="">General practice</option>
            {drills.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
                {d.is_basic ? " ★" : ""}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="log-date">Date</label>
          <input
            id="log-date"
            name="log_date"
            type="date"
            className="input"
            required
            defaultValue={new Date().toISOString().slice(0, 10)}
          />
        </div>
        <div>
          <label className="label" htmlFor="log-reps">Reps / balls hit</label>
          <input
            id="log-reps"
            name="reps_done"
            type="number"
            inputMode="numeric"
            min={0}
            className="input"
            placeholder="e.g. 30"
          />
        </div>
        <div>
          <label className="label" htmlFor="log-feel">How it felt</label>
          <select id="log-feel" name="feel" className="input" defaultValue="Good">
            {PRACTICE_FEELS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="log-score">Score / result</label>
        <input
          id="log-score"
          name="score"
          className="input"
          placeholder="e.g. 7 of 9 up and down · carry 59 yds"
        />
      </div>
      <div>
        <label className="label" htmlFor="log-note">Note for your coach (optional)</label>
        <input
          id="log-note"
          name="note"
          className="input"
          placeholder="Anything they should know…"
        />
      </div>
      {canTickOff ? (
        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
          <input type="checkbox" name="tick_off" className="h-5 w-5 accent-emerald-700" />
          Also tick this drill off for the week
        </label>
      ) : null}
      {state.error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
      ) : null}
      <SubmitButton className="btn-primary" pendingLabel="Logging…">
        Log practice
      </SubmitButton>
    </form>
  );
}
