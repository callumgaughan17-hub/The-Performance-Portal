"use client";

import { useState } from "react";
import { useFormState } from "react-dom";
import { logRound, type Stage6Result } from "@/app/actions-stage6";
import { SubmitButton } from "@/app/submit-button";

/**
 * Add a round — date, course, 9 or 18 holes, gross score, par,
 * greens in regulation, putts, fairways hit / in play, optional
 * note. Par and fairways-in-play are left blank for the usual
 * defaults (72/14 for 18 holes, 36/7 for 9). Strokes Gained-style
 * putting is worked out from putts against the benchmark (32 for
 * 18 holes, 16 for 9) — the pupil never types it in.
 */
export default function RoundForm({
  pupilId,
  pupilLabel,
}: {
  pupilId: string;
  pupilLabel: string;
}) {
  const [formKey, setFormKey] = useState(0);
  return (
    <RoundFormInner
      key={formKey}
      pupilId={pupilId}
      pupilLabel={pupilLabel}
      onReset={() => setFormKey((k) => k + 1)}
    />
  );
}

function RoundFormInner({
  pupilId,
  pupilLabel,
  onReset,
}: {
  pupilId: string;
  pupilLabel: string;
  onReset: () => void;
}) {
  const [state, action] = useFormState<Stage6Result, FormData>(logRound, {
    ok: false,
  });
  const [holes, setHoles] = useState("18");

  if (state.ok) {
    return (
      <div className="rounded-xl bg-masters-50 px-4 py-3 text-sm text-masters-800">
        <p className="font-semibold">
          Round from {state.savedLabel} saved for {pupilLabel}.
        </p>
        <p className="mt-1">
          Score vs par, greens, fairways, putts and Strokes Gained-style
          putting are in the averages above.
        </p>
        <button type="button" onClick={onReset} className="btn-secondary mt-3 w-auto px-4 py-2">
          Add another round
        </button>
      </div>
    );
  }

  return (
    <form action={action} className="card space-y-3">
      <h2 className="font-display text-xl text-masters-800">
        Add a round for {pupilLabel}
      </h2>
      <input type="hidden" name="pupil_id" value={pupilId} />
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="round-date">Date</label>
          <input
            id="round-date"
            name="round_date"
            type="date"
            className="input"
            required
            defaultValue={new Date().toISOString().slice(0, 10)}
          />
        </div>
        <div>
          <label className="label" htmlFor="round-course">Course</label>
          <input
            id="round-course"
            name="course"
            className="input"
            placeholder="e.g. Normanton Golf Club"
          />
        </div>
        <div>
          <label className="label" htmlFor="round-holes">Holes</label>
          <select
            id="round-holes"
            name="holes"
            className="input"
            value={holes}
            onChange={(e) => setHoles(e.target.value)}
          >
            <option value="18">18 holes</option>
            <option value="9">9 holes</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="round-gross">Gross score</label>
          <input
            id="round-gross"
            name="gross_score"
            type="number"
            inputMode="numeric"
            min={1}
            className="input"
            required
            placeholder="Total strokes"
          />
        </div>
        <div>
          <label className="label" htmlFor="round-par">Par</label>
          <input
            id="round-par"
            name="par"
            type="number"
            inputMode="numeric"
            className="input"
            placeholder={holes === "9" ? "36 if blank" : "72 if blank"}
          />
        </div>
        <div>
          <label className="label" htmlFor="round-gir">
            Greens in regulation (of {holes})
          </label>
          <input
            id="round-gir"
            name="gir"
            type="number"
            inputMode="numeric"
            min={0}
            max={Number(holes)}
            className="input"
            placeholder="0"
          />
        </div>
        <div>
          <label className="label" htmlFor="round-putts">Putts</label>
          <input
            id="round-putts"
            name="putts"
            type="number"
            inputMode="numeric"
            min={0}
            className="input"
            placeholder="Total putts"
          />
        </div>
        <div>
          <label className="label" htmlFor="round-fh">Fairways hit</label>
          <input
            id="round-fh"
            name="fairways_hit"
            type="number"
            inputMode="numeric"
            min={0}
            className="input"
            placeholder="0"
          />
        </div>
        <div>
          <label className="label" htmlFor="round-ft">Fairways in play</label>
          <input
            id="round-ft"
            name="fairways_total"
            type="number"
            inputMode="numeric"
            min={0}
            className="input"
            placeholder={holes === "9" ? "7 if blank" : "14 if blank"}
          />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="round-note">Round note (optional)</label>
        <input
          id="round-note"
          name="note"
          className="input"
          placeholder="What decided the score?"
        />
      </div>
      <p className="text-xs text-slate-500">
        Strokes Gained-style putting is worked out from putts against the
        benchmark — 32 putts for 18 holes, 16 for 9. It is a simple
        benchmark comparison, not official Strokes Gained.
      </p>
      {state.error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
      ) : null}
      <SubmitButton className="btn-primary" pendingLabel="Saving round…">
        Save round
      </SubmitButton>
    </form>
  );
}
