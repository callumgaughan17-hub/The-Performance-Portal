import { YARDAGES, parseScores } from "@/lib/combine";
import { TEST_SOURCES, type TestSourceId } from "@/lib/launch-monitor";
import { addCombine } from "@/app/actions-stage2";
import { SubmitButton } from "@/app/submit-button";

/**
 * Coach manual test entry — extracted from the coach Test Centre
 * so group sessions can reuse the exact same form per pupil.
 * Posts to addCombine; inside a group session it also carries
 * session_test_id, the save lands in that session cell, and an
 * existing result prefills the fields for editing.
 */
export type ExistingCombine = {
  test_date?: string;
  total_score?: number;
  source?: string | null;
  scores_json?: unknown;
  drive_distance?: number;
  drive_offline?: number;
  sg_driving?: number;
  sg_approach_long?: number;
  sg_approach_short?: number;
  sg_short_game?: number;
  sg_putting?: number | null;
};

export default function CoachManualCombineForm({
  pupilId,
  defaultSource,
  intro,
  sessionTestId,
  defaultDate,
  existing,
}: {
  pupilId: string;
  defaultSource: TestSourceId;
  intro: string;
  /** Group-session cell this save belongs to, when in a session. */
  sessionTestId?: number;
  /** Prefilled test date (the session date in a group session). */
  defaultDate?: string;
  /** Existing result being edited — fields prefill from it. */
  existing?: ExistingCombine | null;
}) {
  const scores = parseScores(existing?.scores_json);
  const num = (v: number | null | undefined) =>
    v == null || v === 0 ? "" : String(v);
  return (
    <form action={addCombine} className="space-y-3">
      <p className="text-sm text-slate-500">{intro}</p>
      <input type="hidden" name="pupil_id" value={pupilId} />
      {sessionTestId != null ? (
        <input type="hidden" name="session_test_id" value={sessionTestId} />
      ) : null}
      <div>
        <label className="label" htmlFor="test-source">Test system</label>
        <select
          id="test-source"
          name="source"
          className="input"
          defaultValue={
            existing?.source &&
            TEST_SOURCES.some((s) => s.id === existing.source)
              ? existing.source
              : defaultSource
          }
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
          <input
            id="test-date"
            name="test_date"
            type="date"
            className="input"
            required
            defaultValue={existing?.test_date ?? defaultDate ?? ""}
          />
        </div>
        <div>
          <label className="label" htmlFor="total-score">Total score</label>
          <input
            id="total-score"
            name="total_score"
            type="number"
            step="0.1"
            className="input"
            required
            placeholder="e.g. 63"
            defaultValue={existing?.total_score ?? ""}
          />
        </div>
      </div>
      <div>
        <p className="label">Distance from pin, by yardage (yards — leave blank if unknown)</p>
        <div className="grid grid-cols-3 gap-2 md:grid-cols-5">
          {YARDAGES.map((y) => (
            <label key={y} className="block text-xs font-medium text-slate-600">
              {y === "Driver" ? "Driver" : `${y} yds`}
              <input
                name={`yard_${y}`}
                type="number"
                step="0.1"
                className="input mt-1"
                placeholder="—"
                defaultValue={scores[y] ?? ""}
              />
            </label>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="drive-distance">Drive distance (yds)</label>
          <input
            id="drive-distance"
            name="drive_distance"
            type="number"
            step="0.1"
            className="input"
            defaultValue={num(existing?.drive_distance)}
          />
        </div>
        <div>
          <label className="label" htmlFor="drive-offline">Drive offline (yds)</label>
          <input
            id="drive-offline"
            name="drive_offline"
            type="number"
            step="0.1"
            className="input"
            defaultValue={num(existing?.drive_offline)}
          />
        </div>
      </div>
      <div>
        <p className="label">Strokes Gained-style (from your tracking system — leave 0 if unknown)</p>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs font-medium text-slate-600">
            Driving
            <input name="sg_driving" type="number" step="0.1" className="input mt-1" placeholder="0" defaultValue={num(existing?.sg_driving)} />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Approach 120–180y
            <input name="sg_approach_long" type="number" step="0.1" className="input mt-1" placeholder="0" defaultValue={num(existing?.sg_approach_long)} />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Approach 60–100y
            <input name="sg_approach_short" type="number" step="0.1" className="input mt-1" placeholder="0" defaultValue={num(existing?.sg_approach_short)} />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Short game
            <input name="sg_short_game" type="number" step="0.1" className="input mt-1" placeholder="0" defaultValue={num(existing?.sg_short_game)} />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Putting (by hand — or take the putting test below)
            <input name="sg_putting" type="number" step="0.1" className="input mt-1" placeholder="—" defaultValue={existing?.sg_putting ?? ""} />
          </label>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Labelled “Strokes Gained-style” in the app — these are
          from test data, not official on-course Strokes Gained.
        </p>
      </div>
      <SubmitButton className="btn-primary" pendingLabel="Saving test…">
        {existing ? "Save changes" : "Save test"}
      </SubmitButton>
    </form>
  );
}
