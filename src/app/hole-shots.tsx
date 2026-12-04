"use client";

import { useEffect, useMemo, useState } from "react";
import { useFormState } from "react-dom";
import { deleteRoundShot, saveRoundShot, type RoundShotResult } from "@/app/actions-round-shots";
import { SubmitButton } from "@/app/submit-button";
import SectionHeading from "@/app/section-heading";
import { prefillForShot, SHOT_LIES, ShotFields, type ShotDraft } from "@/app/shot-form";
import { handicapLabel, useSgBenchmark } from "@/app/sg-benchmark-toggle";
import { formatSg, SHOT_CLUBS, type RoundShotRow } from "@/lib/practice";
import {
  defaultHoleLength,
  roundShotSG,
  type RoundShotInput,
  type ShotLie,
} from "@/lib/strokes-gained";

/**
 * Shots for one hole of a saved round, shown inline under the
 * hole's scorecard row. The same fields and validation as the
 * standalone shot page (shared ShotFields; saveRoundShot
 * server-side) — add, edit and delete here instead of going to
 * a separate page. The hole's SG is worked out here, in the
 * browser, against the shared benchmark (same as the Performance
 * page and the standalone shot page).
 *
 * Saving shots updates the hole: once a hole is finished (holed
 * out), its score and putts come from the shots, and the round
 * totals follow (server-side, in saveRoundShot). Fairway and
 * penalties are not derivable from shots, so they stay as
 * entered on the hole row.
 */

/** A shot entered in the round form, not saved yet. The parent
 *  assigns tempId; the rest matches the round_shots columns. */
export type PendingShot = {
  tempId: number;
  club: string;
  start_distance_yards: number;
  start_lie: ShotLie;
  finish_distance_yards: number;
  hole_par: number;
  hole_length_yards: number | null;
};

function shotSgPerShot(
  shots: Array<RoundShotInput>,
  benchmark: "scratch" | "tour" | "handicap",
  handicap: number | null,
  puttsInHole: number,
): { total: number; perShot: number[] } {
  let total = 0;
  const perShot = shots.map((s, i) => {
    const value = roundShotSG(
      s,
      (shots[i + 1] ?? null) as RoundShotInput | null,
      benchmark,
      handicap,
      puttsInHole,
    );
    total += value;
    return value;
  });
  return { total, perShot };
}

function benchmarkLabel(
  benchmark: "scratch" | "tour" | "handicap",
  handicap: number | null,
): string {
  return benchmark === "scratch"
    ? "scratch"
    : benchmark === "tour"
      ? "PGA Tour"
      : handicapLabel(handicap);
}

export function HoleShots({
  roundId,
  hole,
  holePar,
  holeLength,
  shots,
  pupilId,
  handicap,
  viewerId,
}: {
  roundId: number;
  hole: number;
  holePar: number;
  holeLength: number | null;
  shots: RoundShotRow[];
  pupilId: string;
  handicap?: number | null;
  /** The signed-in viewer — scopes the stored SG benchmark to
   *  their account (see sg-benchmark-toggle). */
  viewerId?: string | null;
}) {
  const { benchmark } = useSgBenchmark(handicap ?? null, viewerId ?? null);
  const [editing, setEditing] = useState<RoundShotRow | null>(null);
  const [state, action] = useFormState<RoundShotResult, FormData>(saveRoundShot, { ok: false });

  const [form, setForm] = useState<ShotDraft>(() =>
    prefillForShot(shots, holePar, holeLength),
  );
  const [holedOut, setHoledOut] = useState(false);
  useEffect(() => {
    if (editing) {
      setForm({
        club: editing.club,
        startDistance: String(editing.start_distance_yards),
        startLie: editing.start_lie,
        finishDistance: String(editing.finish_distance_yards),
        holePar: editing.hole_par,
        holeLength: editing.hole_length_yards != null ? String(editing.hole_length_yards) : "",
      });
      setHoledOut(editing.finish_distance_yards <= 0);
    } else {
      setForm(prefillForShot(shots, holePar, holeLength));
      setHoledOut(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, state.ok, shots]);

  const puttsInHole = Math.max(
    1,
    shots.filter((s) => s.start_lie === "green").length,
  );
  const holeSg = useMemo(
    () => shotSgPerShot(shots, benchmark, handicap ?? null, puttsInHole),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shots, benchmark, handicap, puttsInHole],
  );
  const lastShot = shots[shots.length - 1];
  const holeFinished = lastShot != null && lastShot.finish_distance_yards <= 0;

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <SectionHeading>
          Hole {hole} — {shots.length} shot{shots.length === 1 ? "" : "s"}
        </SectionHeading>
        {shots.length > 0 ? (
          <p className="text-sm font-semibold text-slate-700">
            Hole SG ({benchmarkLabel(benchmark, handicap ?? null)}):{" "}
            <span className={holeSg.total >= 0 ? "text-masters-700" : "text-red-600"}>
              {formatSg(holeSg.total)}
            </span>
          </p>
        ) : null}
      </div>

      {shots.length === 0 ? (
        <p className="text-sm text-slate-500">
          No shots on this hole yet — the tee shot below is prefilled
          with the hole length and a Driver.
        </p>
      ) : (
        <>
          <ul className="divide-y divide-slate-100">
            {shots.map((s, i) => (
              <li key={s.id} className="py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-semibold text-slate-900">
                    Shot {s.shot_number} · {s.club}
                  </p>
                  <p
                    className={`shrink-0 text-sm font-semibold ${
                      holeSg.perShot[i] >= 0 ? "text-masters-700" : "text-red-600"
                    }`}
                  >
                    SG {formatSg(holeSg.perShot[i])}
                  </p>
                </div>
                <p className="text-sm text-slate-500">
                  {s.start_distance_yards} yds, {s.start_lie}
                  {" → "}
                  {s.finish_distance_yards <= 0
                    ? "holed out"
                    : `${s.finish_distance_yards} yds from the pin`}
                </p>
                <div className="mt-1 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setEditing(s)}
                    className="text-xs font-semibold text-masters-700 underline"
                  >
                    Edit
                  </button>
                  <form
                    action={async (fd: FormData) => {
                      await deleteRoundShot(fd);
                    }}
                  >
                    <input type="hidden" name="shot_id" value={s.id} />
                    <button
                      type="submit"
                      className="text-xs font-semibold text-slate-400 underline"
                    >
                      Delete
                    </button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
          {!holeFinished ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Hole unfinished — no holed-out shot yet. Add the next shot
              below, or tick “Holed out” on it.
            </p>
          ) : null}
        </>
      )}

      <form action={action} className="space-y-3">
        <h3 className="font-display text-lg text-masters-800">
          {editing ? `Edit shot ${editing.shot_number} — hole ${hole}` : `Add a shot — hole ${hole}`}
        </h3>
        <input type="hidden" name="pupil_id" value={pupilId} />
        <input type="hidden" name="round_id" value={roundId} />
        <input type="hidden" name="hole_number" value={hole} />
        {editing ? <input type="hidden" name="shot_id" value={editing.id} /> : null}

        <ShotFields
          draft={form}
          onDraftChange={(patch) => setForm((f) => ({ ...f, ...patch }))}
          onParChange={(par) => {
            setForm((f) => ({
              ...f,
              holePar: par,
              ...(shots.length === 0
                ? {
                    club: par === 3 ? "7 Iron" : "Driver",
                    startDistance: String(form.holeLength || defaultHoleLength(par)),
                  }
                : {}),
            }));
          }}
          onHoleLengthChange={(v) => {
            setForm((f) => ({
              ...f,
              holeLength: v,
              ...(shots.length === 0 && v !== "" ? { startDistance: v } : {}),
            }));
          }}
          holedOut={holedOut}
          onHoledOutChange={setHoledOut}
          idPrefix={`hole-${hole}`}
        />

        <p className="text-xs text-slate-500">
          Saving shots updates this hole — once it is finished (holed
          out), its score and putts come from the shots and the round
          totals follow. Fairway and penalties stay as entered on the
          hole. Tee strokes gained uses the hole length above (or the
          par default when blank, and is then an estimate).
        </p>
        {state.error ? (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
        ) : null}
        {state.ok ? (
          <p className="rounded-xl bg-masters-50 px-3 py-2 text-sm font-semibold text-masters-800">
            Saved — {state.savedLabel}.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <SubmitButton className="btn-primary" pendingLabel="Saving shot…">
            {editing ? "Save changes" : "Add shot"}
          </SubmitButton>
          {editing ? (
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="btn-secondary w-auto px-4 py-2"
            >
              Cancel edit
            </button>
          ) : null}
        </div>
      </form>
    </div>
  );
}

/** Client-side check mirroring the server rules, so a bad shot is
 *  caught before it is added to the round being entered. */
function validateDraft(draft: ShotDraft, holedOut: boolean): string | null {
  if (!(SHOT_CLUBS as readonly string[]).includes(draft.club)) return "Pick a club.";
  if (!SHOT_LIES.some((l) => l.value === draft.startLie)) {
    return "Pick where the shot started from.";
  }
  const start = Number(draft.startDistance);
  if (draft.startDistance === "" || !Number.isFinite(start) || start < 0 || start > 700) {
    return "Start distance should be between 0 and 700 yards.";
  }
  const finish = holedOut ? 0 : Number(draft.finishDistance);
  if (!holedOut && (draft.finishDistance === "" || !Number.isFinite(finish) || finish < 0 || finish > 700)) {
    return "Finish distance should be between 0 and 700 yards.";
  }
  if (![3, 4, 5].includes(draft.holePar)) return "Par should be 3, 4 or 5.";
  if (draft.holeLength !== "") {
    const len = Number(draft.holeLength);
    if (!Number.isFinite(len) || len < 50 || len > 700) {
      return "Hole length should be between 50 and 700 yards.";
    }
  }
  return null;
}

/**
 * Shots for one hole while the round is being entered. Pending
 * shots live in the parent's state and are sent with the round
 * (`shots_json` in logRound) — nothing is saved until the round
 * itself is saved. Same fields and prefill as everywhere else
 * (shared ShotFields).
 */
export function PendingHoleShots({
  hole,
  holePar,
  holeLength,
  shots,
  handicap,
  viewerId,
  onAdd,
  onRemove,
}: {
  hole: number;
  holePar: number;
  holeLength: number | null;
  shots: PendingShot[];
  handicap?: number | null;
  /** The signed-in viewer — scopes the stored SG benchmark to
   *  their account (see sg-benchmark-toggle). */
  viewerId?: string | null;
  onAdd: (shot: Omit<PendingShot, "tempId">) => void;
  onRemove: (tempId: number) => void;
}) {
  const { benchmark } = useSgBenchmark(handicap ?? null, viewerId ?? null);
  const [draft, setDraft] = useState<ShotDraft>(() =>
    prefillForShot(shots, holePar, holeLength),
  );
  const [holedOut, setHoledOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Re-prefill after a shot is added or removed, for the next one.
  useEffect(() => {
    setDraft(prefillForShot(shots, holePar, holeLength));
    setHoledOut(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shots]);

  const puttsInHole = Math.max(
    1,
    shots.filter((s) => s.start_lie === "green").length,
  );
  // Pending shots have no id yet — give them their hole and
  // order for the SG maths (roundShotSG reads neither, but the
  // type wants them).
  const shotInputs = useMemo(
    () =>
      shots.map((s, i) => ({ ...s, hole_number: hole, shot_number: i + 1 })),
    [shots, hole],
  );
  const holeSg = useMemo(
    () => shotSgPerShot(shotInputs, benchmark, handicap ?? null, puttsInHole),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shotInputs, benchmark, handicap, puttsInHole],
  );
  const lastShot = shots[shots.length - 1];
  const holeFinished = lastShot != null && lastShot.finish_distance_yards <= 0;

  const addShot = () => {
    const problem = validateDraft(draft, holedOut);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    onAdd({
      club: draft.club,
      start_distance_yards: Number(draft.startDistance),
      // Validated just above (validateDraft checks the lie list).
      start_lie: draft.startLie as ShotLie,
      finish_distance_yards: holedOut ? 0 : Number(draft.finishDistance),
      hole_par: draft.holePar,
      hole_length_yards: draft.holeLength === "" ? null : Number(draft.holeLength),
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <SectionHeading>
          Shots — hole {hole} (optional)
        </SectionHeading>
        {shots.length > 0 ? (
          <p className="text-sm font-semibold text-slate-700">
            Hole SG ({benchmarkLabel(benchmark, handicap ?? null)}):{" "}
            <span className={holeSg.total >= 0 ? "text-masters-700" : "text-red-600"}>
              {formatSg(holeSg.total)}
            </span>
          </p>
        ) : null}
      </div>
      <p className="text-xs text-slate-500">
        Shots save with the round — nothing is saved until you save the
        round itself. Once a hole&apos;s shots are finished (holed out),
        its score and putts come from the shots; fairway and penalties
        stay as entered.
      </p>

      {shots.length > 0 ? (
        <ul className="divide-y divide-slate-100">
          {shots.map((s, i) => (
            <li key={s.tempId} className="py-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-semibold text-slate-900">
                  Shot {i + 1} · {s.club}
                </p>
                <p
                  className={`shrink-0 text-sm font-semibold ${
                    holeSg.perShot[i] >= 0 ? "text-masters-700" : "text-red-600"
                  }`}
                >
                  SG {formatSg(holeSg.perShot[i])}
                </p>
              </div>
              <p className="text-sm text-slate-500">
                {s.start_distance_yards} yds, {s.start_lie}
                {" → "}
                {s.finish_distance_yards <= 0
                  ? "holed out"
                  : `${s.finish_distance_yards} yds from the pin`}
              </p>
              <button
                type="button"
                onClick={() => onRemove(s.tempId)}
                className="mt-1 text-xs font-semibold text-slate-400 underline"
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-500">
          No shots on this hole yet — the tee shot below is prefilled
          with the hole length and a Driver.
        </p>
      )}
      {!holeFinished && shots.length > 0 ? (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Hole unfinished — add the holed-out shot below, or leave the
          shots off and the typed score stands.
        </p>
      ) : null}

      <div className="space-y-3">
        <ShotFields
          draft={draft}
          onDraftChange={(patch) => setDraft((f) => ({ ...f, ...patch }))}
          onParChange={(par) => {
            setDraft((f) => ({
              ...f,
              holePar: par,
              ...(shots.length === 0
                ? {
                    club: par === 3 ? "7 Iron" : "Driver",
                    startDistance: String(draft.holeLength || defaultHoleLength(par)),
                  }
                : {}),
            }));
          }}
          onHoleLengthChange={(v) => {
            setDraft((f) => ({
              ...f,
              holeLength: v,
              ...(shots.length === 0 && v !== "" ? { startDistance: v } : {}),
            }));
          }}
          holedOut={holedOut}
          onHoledOutChange={setHoledOut}
          idPrefix={`entry-hole-${hole}`}
          required={false}
        />
        {error ? (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        ) : null}
        <div>
          <button type="button" onClick={addShot} className="btn-primary">
            Add shot {shots.length + 1} — hole {hole}
          </button>
        </div>
      </div>
    </div>
  );
}
