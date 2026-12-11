"use client";

import { useState } from "react";
import { useFormState } from "react-dom";
import {
  previewCsvCombine,
  saveCsvCombine,
  type CombineCsvPreview,
  type CombineCsvSave,
} from "@/app/actions-stage2";
import { SubmitButton } from "@/app/submit-button";

/**
 * Combine CSV import — upload a Trackman Performance Studio Shot
 * Analysis CSV export, check the numbers it pulls out, then save.
 * Two steps on purpose: the parsed values are shown for
 * confirmation before anything is saved. The file is read on the
 * server and never stored — only the confirmed Combine test is.
 *
 * Honest limits, shown on the preview, not hidden:
 *  - Distance from pin is worked out per shot from carry + side
 *    (the export has no Distance from Pin column).
 *  - Shots are grouped to the nearest Combine target (the export
 *    has no Target column); shots that sit nowhere near a target
 *    are left out and counted.
 *  - The Combine score is NOT in a TPS export — Trackman's scoring
 *    is not published. The total score can be typed in from the
 *    Trackman report on the confirm screen, or left at 0.
 */
function CombineCsvFormInner({
  pupilId,
  pupilLabel,
  onReset,
  sessionTestId,
  sessionHref,
}: {
  pupilId: string;
  pupilLabel: string;
  onReset: () => void;
  /** Group-session cell this import fills, when in a session. */
  sessionTestId?: number;
  sessionHref?: string;
}) {
  const [preview, previewAction] = useFormState<CombineCsvPreview, FormData>(
    previewCsvCombine,
    { ok: false },
  );
  const [saved, saveAction] = useFormState<CombineCsvSave, FormData>(
    saveCsvCombine,
    { ok: false },
  );
  const parsed = preview.ok ? preview.parsed : undefined;

  if (saved.ok) {
    return (
      <div className="rounded-xl bg-masters-50 px-4 py-3 text-sm text-masters-800">
        <p className="font-semibold">
          Combine test from {saved.savedDate} saved for {pupilLabel}.
        </p>
        {sessionHref ? (
          <p className="mt-2">
            <a href={sessionHref} className="font-semibold text-masters-700 underline">
              ← Back to the group session
            </a>
          </p>
        ) : null}
        <p className="mt-1">
          The yardages and drive numbers are in from the CSV. The
          Strokes Gained-style figures are 0 until they are worked out
          or entered by hand, as a TPS export does not carry them.
        </p>
        <button type="button" onClick={onReset} className="btn-secondary mt-3 w-auto px-4 py-2">
          Import another CSV
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <form action={previewAction} encType="multipart/form-data" className="space-y-3">
        <input type="hidden" name="pupil_id" value={pupilId} />
        <div>
          <label className="label" htmlFor="csv-file">
            Trackman CSV file
          </label>
          <input
            id="csv-file"
            name="csv_file"
            type="file"
            accept=".csv,text/csv"
            className="input"
            required
          />
          <p className="mt-1 text-xs text-slate-500">
            From Trackman Performance Studio: Shot Analysis → Table
            View → Export → TrackMan CSV. Nothing is saved until you
            check the numbers below and confirm.
          </p>
        </div>
        {preview.error ? (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{preview.error}</p>
        ) : null}
        <SubmitButton className="btn-secondary" pendingLabel="Reading CSV…">
          Read CSV
        </SubmitButton>
      </form>

      {parsed ? (
        <form action={saveAction} className="space-y-3 border-t border-slate-100 pt-3">
          <input type="hidden" name="pupil_id" value={pupilId} />
          {sessionTestId != null ? (
            <input type="hidden" name="session_test_id" value={sessionTestId} />
          ) : null}
          <input type="hidden" name="payload" value={JSON.stringify(parsed)} />
          <p className="text-sm text-slate-600">
            {parsed.shotsRead} shots read
            {parsed.shotsUnassigned > 0
              ? ` — ${parsed.shotsUnassigned} could not be placed near a Combine target and were left out`
              : ""}
            . Columns found: {parsed.columnsFound.join(", ")}.
          </p>

          {parsed.warnings.length ? (
            <ul className="space-y-1 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {parsed.warnings.map((w) => (
                <li key={w}>• {w}</li>
              ))}
            </ul>
          ) : null}

          <div className="grid grid-cols-2 gap-3 text-sm">
            <p className="rounded-xl bg-slate-50 px-3 py-2">
              Total Combine score:{" "}
              <span className="font-display text-lg font-bold text-masters-800">
                {parsed.totalScore != null ? parsed.totalScore : "— not in CSV"}
              </span>
            </p>
            <p className="rounded-xl bg-slate-50 px-3 py-2">
              Drive ({parsed.driveShots} shots):{" "}
              <span className="font-semibold">
                {parsed.driveDistanceYds != null ? `${parsed.driveDistanceYds} yds` : "—"}
              </span>
              {" · "}offline{" "}
              <span className="font-semibold">
                {parsed.driveOfflineYds != null ? `${parsed.driveOfflineYds} yds` : "—"}
              </span>
            </p>
          </div>

          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-bold tracking-wide text-slate-500">
                <th className="py-1 pr-2">Target</th>
                <th className="py-1 pr-2">Shots</th>
                <th className="py-1 pr-2">Score</th>
                <th className="py-1">Distance from pin</th>
              </tr>
            </thead>
            <tbody>
              {parsed.yardages.map((y) => (
                <tr key={y.yardage} className="border-t border-slate-100">
                  <td className="py-1.5 pr-2 font-medium">{y.yardage} yds</td>
                  <td className="py-1.5 pr-2">{y.shots}</td>
                  <td className="py-1.5 pr-2">{y.score != null ? y.score : "—"}</td>
                  <td className="py-1.5">{y.avgFromPinYds} yds</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="csv-test-date">Test date</label>
              <input
                id="csv-test-date"
                name="test_date"
                type="date"
                className="input"
                defaultValue={parsed.testDate ?? ""}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="csv-total-score">
                Total Combine score (from the Trackman report)
              </label>
              <input
                id="csv-total-score"
                name="total_score"
                type="number"
                step="0.1"
                min="0"
                max="100"
                className="input"
                defaultValue={parsed.totalScore ?? ""}
                placeholder="Leave blank if unknown"
              />
            </div>
          </div>
          <p className="text-xs text-slate-500">
            Distance from pin is worked out from each shot&apos;s carry
            and side — the CSV does not carry it. The Combine score is
            Trackman&apos;s own scoring and is not in a TPS export, so
            type it in from the report if you want it; otherwise the
            test saves with a score of 0 and the panel shows “—”.
            Strokes Gained-style figures and putting are not in the
            CSV; they stay 0 until entered by hand.
          </p>
          {saved.error ? (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{saved.error}</p>
          ) : null}
          <SubmitButton className="btn-primary" pendingLabel="Saving…">
            Save this Combine test
          </SubmitButton>
        </form>
      ) : null}
    </div>
  );
}

export default function CombineCsvForm({
  pupilId,
  pupilLabel,
  sessionTestId,
  sessionHref,
  /** Inside a SettingsSection the box is the card and the heading,
      so the form renders bare (no .card wrapper, no own heading).
      Default off — every other caller keeps the card. */
  bare = false,
}: {
  pupilId: string;
  pupilLabel: string;
  sessionTestId?: number;
  sessionHref?: string;
  bare?: boolean;
}) {
  const [round, setRound] = useState(0);
  return (
    <section className={bare ? "space-y-3" : "card box-dark space-y-3"}>
      {bare ? null : (
        <h2 className="font-display text-xl text-masters-800">
          Import a Combine test from a Trackman CSV
        </h2>
      )}
      <CombineCsvFormInner
        key={round}
        pupilId={pupilId}
        pupilLabel={pupilLabel}
        onReset={() => setRound((r) => r + 1)}
        sessionTestId={sessionTestId}
        sessionHref={sessionHref}
      />
    </section>
  );
}
