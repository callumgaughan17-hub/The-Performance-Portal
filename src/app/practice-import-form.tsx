"use client";

import { useState } from "react";
import { useFormState } from "react-dom";
import {
  previewPracticeImport,
  savePracticeImport,
  type PracticeImportPreview,
  type PracticeImportSave,
} from "@/app/actions-practice-import";
import { SubmitButton } from "@/app/submit-button";
import { summarisePracticeShots, type ImportPreview } from "@/lib/practiceImport";

/**
 * Practice-session import — paste a Trackman report link, or upload
 * a launch-monitor CSV, check the numbers it pulls out, then save.
 * Two steps on purpose: the parsed values are shown for
 * confirmation before anything is saved. The file is read on the
 * server and never stored — only the confirmed session is.
 *
 * Honest limits, shown on the preview, not hidden:
 *  - A Trackman practice report carries no target distance, and
 *    neither do the CSVs — so shots are scored Combine-style only
 *    when a target is typed in per club on the confirm screen.
 *    Without one, the session still saves with its raw numbers
 *    (averages, consistency, dispersion) and no SG.
 *  - Trackman distances are normalised to 25°C at sea level, as
 *    Trackman reports them.
 *  - A CSV the system cannot be told apart from is filed as
 *    "Launch monitor" — the source can be corrected on the
 *    confirm screen.
 */

const SOURCE_LABELS: Array<{ value: string; label: string }> = [
  { value: "trackman", label: "Trackman" },
  { value: "flightscope", label: "FlightScope" },
  { value: "skytrak", label: "SkyTrak" },
  { value: "foresight", label: "Foresight" },
  { value: "other", label: "Launch monitor (other)" },
];

function sourceLabel(source: string): string {
  return SOURCE_LABELS.find((s) => s.value === source)?.label ?? "Launch monitor";
}

function fmt(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toFixed(digits);
}

function offlineLabel(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  if (Math.abs(v) < 0.5) return "0.0";
  return `${Math.abs(v).toFixed(1)}${v < 0 ? "L" : "R"}`;
}

function PreviewShotTable({ preview }: { preview: ImportPreview }) {
  const shown = preview.shots.slice(0, 15);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b text-xs uppercase tracking-wide text-slate-400">
            <th className="py-1 pr-2">#</th>
            <th className="py-1 pr-2">Club</th>
            <th className="py-1 pr-2">Ball</th>
            <th className="py-1 pr-2">Carry</th>
            <th className="py-1 pr-2">Offline</th>
            <th className="py-1 pr-2">Spin</th>
            <th className="py-1 pr-2">Launch</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((s) => (
            <tr key={s.shotNumber} className="border-b border-slate-100">
              <td className="py-1 pr-2 text-slate-500">{s.shotNumber}</td>
              <td className="py-1 pr-2">{s.club}</td>
              <td className="py-1 pr-2">{fmt(s.ballSpeedMph)} mph</td>
              <td className="py-1 pr-2">{fmt(s.carryYds)} yds</td>
              <td className="py-1 pr-2">{offlineLabel(s.offlineYds)}</td>
              <td className="py-1 pr-2">{s.spinRpm != null ? s.spinRpm.toLocaleString() : "—"}</td>
              <td className="py-1 pr-2">{s.launchAngle != null ? `${fmt(s.launchAngle)}°` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {preview.shots.length > shown.length ? (
        <p className="mt-1 text-xs text-slate-500">
          Showing the first {shown.length} of {preview.shots.length} shots — the rest save with them.
        </p>
      ) : null}
    </div>
  );
}

function PracticeImportFormInner({
  pupilId,
  pupilLabel,
  bare = false,
  onReset,
}: {
  pupilId: string;
  pupilLabel: string;
  /** Inside a SettingsSection the box is the card and the heading,
      so the form renders bare (no .card wrapper, no own heading).
      Default off — every other caller keeps the card. */
  bare?: boolean;
  onReset: () => void;
}) {
  const [previewState, previewAction] = useFormState<PracticeImportPreview, FormData>(
    previewPracticeImport,
    { ok: false },
  );
  const [saveState, saveAction] = useFormState<PracticeImportSave, FormData>(
    savePracticeImport,
    { ok: false },
  );
  const [route, setRoute] = useState<"link" | "csv">("link");
  const [targets, setTargets] = useState<Record<number, string>>({});

  const preview = previewState.ok ? previewState.preview : undefined;
  const today = new Date().toISOString().slice(0, 10);

  if (saveState.ok) {
    return (
      <section className={bare ? "" : "card"}>
        {bare ? null : (
          <h2 className="font-display text-xl text-masters-800">Imported practice session</h2>
        )}
        <p className="mt-1 text-sm text-slate-600">
          Saved: {saveState.savedLabel} for {pupilLabel}.
        </p>
        <button type="button" className="btn-secondary mt-3" onClick={onReset}>
          Import another session
        </button>
      </section>
    );
  }

  if (preview) {
    const summary = summarisePracticeShots(preview.shots);
    const dateDefault = preview.sessionDate ?? today;
    return (
      <section className={bare ? "" : "card"}>
        {bare ? null : (
          <h2 className="font-display text-xl text-masters-800">Check this session</h2>
        )}
        <p className="mt-1 text-sm text-slate-600">
          {sourceLabel(preview.source)} — {preview.shotCount} shots
          {preview.clubs.length ? ` (${preview.clubs.join(", ")})` : ""}
          {preview.playerName ? ` — ${preview.playerName}` : ""} — for {pupilLabel}.
          Nothing is saved until you press Save session.
        </p>

        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <span className="rounded-full bg-slate-100 px-3 py-1">
            Avg carry {fmt(summary.avgCarryYds)} yds
          </span>
          <span className="rounded-full bg-slate-100 px-3 py-1">
            Consistency ±{fmt(summary.carryStddevYds)} yds
          </span>
          <span className="rounded-full bg-slate-100 px-3 py-1">
            Avg ball {fmt(summary.avgBallMph)} mph
          </span>
          <span className="rounded-full bg-slate-100 px-3 py-1">
            Avg offline {fmt(summary.meanAbsOfflineYds)} yds
            {summary.missLeft || summary.missRight
              ? ` (${summary.missLeft}L / ${summary.missRight}R)`
              : ""}
          </span>
        </div>

        {preview.warnings.length > 0 ? (
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-amber-800">
            {preview.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        ) : null}

        <form action={saveAction} className="mt-4 space-y-4">
          <input type="hidden" name="pupil_id" value={pupilId} />
          <input type="hidden" name="payload" value={JSON.stringify(preview)} />
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="import-date">Session date</label>
              <input
                id="import-date"
                name="session_date"
                type="date"
                className="input"
                defaultValue={dateDefault}
                max={today}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="import-source">System</label>
              <select id="import-source" name="source" className="input" defaultValue={preview.source}>
                {SOURCE_LABELS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <p className="text-sm font-medium text-slate-700">
              Target distance per club (optional)
            </p>
            <p className="text-xs text-slate-500">
              Shots are scored Combine-style against the target you set
              for their club. Leave it blank and the shots save unscored
              — averages and dispersion only, no SG.
            </p>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {preview.clubs.map((club, i) => {
                const clubShots = preview.shots.filter((s) => s.club === club);
                const clubAvg = summarisePracticeShots(clubShots);
                return (
                  <label key={club} className="block">
                    <span className="text-xs font-medium text-slate-600">
                      {club} — {clubShots.length} shots, avg carry {fmt(clubAvg.avgCarryYds)} yds
                    </span>
                    <input
                      type="number"
                      name={`target_${i}`}
                      className="input mt-1"
                      placeholder="e.g. 175"
                      min={20}
                      max={400}
                      value={targets[i] ?? ""}
                      onChange={(e) => setTargets({ ...targets, [i]: e.target.value })}
                    />
                  </label>
                );
              })}
            </div>
          </div>

          <PreviewShotTable preview={preview} />

          {saveState.error ? (
            <p className="text-sm font-medium text-red-700">{saveState.error}</p>
          ) : null}
          <div className="flex gap-2">
            <SubmitButton className="btn-primary" pendingLabel="Saving…">
              Save session
            </SubmitButton>
            <button type="button" className="btn-secondary" onClick={onReset}>
              Start again
            </button>
          </div>
        </form>
      </section>
    );
  }

  return (
    <section className={bare ? "" : "card"}>
      {bare ? null : (
        <h2 className="font-display text-xl text-masters-800">Import a practice session</h2>
      )}
      <p className="mt-1 text-sm text-slate-600">
        Bring a launch-monitor session in for {pupilLabel} — paste a Trackman
        report link, or upload a CSV from FlightScope, SkyTrak, Foresight
        or Trackman. The shots save with their club and ball numbers.
      </p>

      <div className="mt-3 flex gap-2" role="tablist" aria-label="Import route">
        <button
          type="button"
          role="tab"
          aria-selected={route === "link"}
          className={route === "link" ? "btn-primary w-auto px-4 py-2" : "btn-secondary w-auto px-4 py-2"}
          onClick={() => setRoute("link")}
        >
          Trackman link
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={route === "csv"}
          className={route === "csv" ? "btn-primary w-auto px-4 py-2" : "btn-secondary w-auto px-4 py-2"}
          onClick={() => setRoute("csv")}
        >
          CSV file
        </button>
      </div>

      <form action={previewAction} className="mt-3 space-y-3">
        <input type="hidden" name="pupil_id" value={pupilId} />
        {route === "link" ? (
          <div>
            <label className="label" htmlFor="import-link">Trackman report link</label>
            <input
              id="import-link"
              name="trackman_link"
              type="url"
              className="input"
              placeholder="https://tm-short.me/… or the full web-dynamic-reports link"
            />
            <p className="mt-1 text-xs text-slate-500">
              From a practice session in Trackman — Share → Copy link.
              A Combine report link belongs on the Test Area page instead.
            </p>
          </div>
        ) : (
          <div>
            <label className="label" htmlFor="import-csv">CSV file</label>
            <input id="import-csv" name="csv_file" type="file" accept=".csv,text/csv" className="input" />
            <p className="mt-1 text-xs text-slate-500">
              FlightScope: myflightscope.com → Export to CSV. SkyTrak:
              Driving Range → History → Export → CSV. Foresight: FSX 2020
              / Pro Studio → Export → CSV. Trackman: TPS → Shot Analysis
              → Export → TrackMan CSV.
            </p>
          </div>
        )}
        {previewState.error ? (
          <p className="text-sm font-medium text-red-700">{previewState.error}</p>
        ) : null}
        <SubmitButton className="btn-secondary" pendingLabel="Reading session…">
          Read session
        </SubmitButton>
      </form>
    </section>
  );
}

/** Practice-session import form (client wrapper: remounts the inner
 * form after a save so a fresh import starts clean). */
export default function PracticeImportForm({
  pupilId,
  pupilLabel,
  /** Inside a SettingsSection the box is the card and the heading —
      see PracticeImportFormInner. Default off. */
  bare = false,
}: {
  pupilId: string;
  pupilLabel: string;
  bare?: boolean;
}) {
  const [key, setKey] = useState(0);
  return <PracticeImportFormInner key={key} pupilId={pupilId} pupilLabel={pupilLabel} bare={bare} onReset={() => setKey((k) => k + 1)} />;
}
