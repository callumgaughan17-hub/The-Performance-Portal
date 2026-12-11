"use client";

import { useState } from "react";
import { useFormState } from "react-dom";
import {
  previewCombineLink,
  saveImportedCombine,
  type CombineImportPreview,
  type CombineImportSave,
} from "@/app/actions-stage2";
import { SubmitButton } from "@/app/submit-button";

/**
 * Combine link import — paste a shared Trackman report link, check
 * the numbers it pulls back, then save. Two steps on purpose: the
 * parsed values are shown for confirmation before anything is
 * saved. Manual entry stays available on the same page as fallback.
 */
function CombineImportFormInner({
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
  const [preview, previewAction] = useFormState<CombineImportPreview, FormData>(
    previewCombineLink,
    { ok: false },
  );
  const [saved, saveAction] = useFormState<CombineImportSave, FormData>(
    saveImportedCombine,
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
          The score, yardages and drive numbers are in — the Strokes
          Gained-style figures are 0 until they are worked out or
          entered by hand, as the Trackman report does not carry them.
        </p>
        <button type="button" onClick={onReset} className="btn-secondary mt-3 w-auto px-4 py-2">
          Import another report
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <form action={previewAction} className="space-y-3">
        <input type="hidden" name="pupil_id" value={pupilId} />
        <div>
          <label className="label" htmlFor="report-link">
            Trackman report link
          </label>
          <input
            id="report-link"
            name="report_link"
            type="url"
            className="input"
            placeholder="https://web-dynamic-reports.trackmangolf.com/?r=…"
            required
          />
          <p className="mt-1 text-xs text-slate-500">
            From Trackman Golf / myTrackman: open the Combine test and
            copy its share link. Nothing is saved until you check the
            numbers below and confirm.
          </p>
        </div>
        {preview.error ? (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{preview.error}</p>
        ) : null}
        <SubmitButton className="btn-secondary" pendingLabel="Fetching report…">
          Fetch report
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
            Report for <span className="font-semibold text-slate-900">{parsed.playerName}</span> —{" "}
            {parsed.testDate}. Check this is the right test, then save it.
          </p>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <p className="rounded-xl bg-slate-50 px-3 py-2">
              Total Combine score:{" "}
              <span className="font-display text-lg font-bold text-masters-800">{parsed.totalScore}</span>
            </p>
            <p className="rounded-xl bg-slate-50 px-3 py-2">
              Drive:{" "}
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
                <th className="py-1 pr-2">Score</th>
                <th className="py-1">Distance from pin</th>
              </tr>
            </thead>
            <tbody>
              {parsed.yardages.map((y) => (
                <tr key={y.yardage} className="border-t border-slate-100">
                  <td className="py-1.5 pr-2 font-medium">{y.yardage} yds</td>
                  <td className="py-1.5 pr-2">{y.score}</td>
                  <td className="py-1.5">{y.distanceFromPinYds} yds</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-slate-500">
            Trackman&apos;s Combine targets are 60–180 yards in steps of
            10/20/40. Strokes Gained-style figures and putting are not
            in the report; they stay 0 until entered by hand.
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

export default function CombineImportForm({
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
          Import a Combine test from a Trackman link
        </h2>
      )}
      <CombineImportFormInner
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
