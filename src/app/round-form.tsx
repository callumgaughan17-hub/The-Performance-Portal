"use client";

import { useMemo, useRef, useState } from "react";
import { useFormState } from "react-dom";
import { logRound, updateRoundHoles, type Stage6Result } from "@/app/actions-stage6";
import { PendingHoleShots, type PendingShot } from "@/app/hole-shots";
import { SubmitButton } from "@/app/submit-button";
import {
  deriveGir,
  formatSg,
  sgPuttingStyle,
  type RoundHoleRow,
} from "@/lib/practice";

/**
 * Add a round — two modes, one form.
 *
 * "Quick totals" is the form as it always was: date, course, 9 or
 * 18 holes, gross score, par, greens, putts, fairways, note.
 *
 * "Hole by hole" is a scorecard: 18 holes, or 9 with a front/back
 * choice. One card per hole, stacked vertically — par, score and
 * putts are tap steppers, fairway is buttons, no keyboard and no
 * sideways scrolling on a phone. Score starts at par (1–15);
 * putts start BLANK and must be entered on every hole — 0 is a
 * valid entry (holed out from off the green, say), so blank and
 * 0 are told apart and a blank putts field blocks the save. The
 * putts stepper goes blank → 1 → 0 → blank as you tap down from
 * 1, so 0 is reachable and a cleared putts stays blank. Score is
 * number | null and is never clamped from blank to 1 (the old
 * text input did that — the score-snap bug, 2026-12-05). GIR
 * is derived per hole (green reached in score − putts strokes,
 * GIR when that is ≤ par − 2) and shown as a badge you can tap
 * to override. Each hole also takes its shots inline (optional):
 * they save with the round, and once a hole's shots are finished
 * (holed out) its score and putts come from the shots. Totals
 * are worked out live from the holes and shown above the card;
 * the server re-works them out from the holes on save, so the
 * totals row can never disagree with the scorecard.
 */
/**
 * Edit mode: a saved hole-by-hole round, opened pre-filled from
 * its round_holes. `derivedHoles` are the hole numbers whose
 * score/putts/par/GIR come from finished shots — those fields
 * are disabled in the form (edit the shots to change them) and
 * the server re-derives them on save. Quick-totals rounds have
 * no edit prop — they have no holes to edit.
 */
export type RoundEdit = {
  roundId: number;
  roundDate: string;
  course: string;
  note: string;
  holes: RoundHoleRow[];
  derivedHoles: number[];
};

export default function RoundForm({
  pupilId,
  pupilLabel,
  handicap,
  viewerId,
  edit,
  onDone,
  /** Inside a SettingsSection the box is the card and the heading,
      so the form renders bare (no .card wrapper, no own heading).
      Default off — every other caller keeps the card. */
  bare = false,
}: {
  pupilId: string;
  pupilLabel: string;
  /** The pupil's stored handicap — drives the SG benchmark on the
   *  inline shots. Null when unset (benchmark falls back to scratch). */
  handicap?: number | null;
  /** The signed-in viewer — scopes the stored SG benchmark to
   *  their account (see sg-benchmark-toggle). */
  viewerId?: string | null;
  /** Edit mode — see RoundEdit above. Omit to add a new round. */
  edit?: RoundEdit;
  /** Called when the edit is saved and the user taps Done. */
  onDone?: () => void;
  bare?: boolean;
}) {
  const [formKey, setFormKey] = useState(0);
  return (
    <RoundFormInner
      key={formKey}
      pupilId={pupilId}
      pupilLabel={pupilLabel}
      handicap={handicap ?? null}
      viewerId={viewerId ?? null}
      edit={edit}
      onDone={onDone}
      bare={bare}
      onReset={() => setFormKey((k) => k + 1)}
    />
  );
}

type Fairway = "hit" | "left" | "right" | null;

type HoleEntry = {
  hole: number;
  par: number;
  /** null = cleared while typing (blank on the form — blocks the
   *  save, same as putts). The old code clamped an empty score
   *  straight to 1, so clearing the field to retype it snapped
   *  straight back to 1 and the score could never be changed. */
  score: number | null;
  /** null = not entered yet (blank on the form — blocks the save). */
  putts: number | null;
  fairway: Fairway;
  penalties: number;
  /** null = use the derived GIR; true/false = tapped override. */
  girOverride: boolean | null;
};

function makeHoles(count: number, start: number): HoleEntry[] {
  return Array.from({ length: count }, (_, i) => ({
    hole: start + i,
    par: 4,
    score: 4,
    putts: null,
    fairway: null,
    penalties: 0,
    girOverride: null,
  }));
}

function girOf(h: HoleEntry): boolean {
  if (h.girOverride != null) return h.girOverride;
  // GIR cannot be derived until the score and putts are entered.
  if (h.score == null || h.putts == null) return false;
  return deriveGir(h.par, h.score, h.putts);
}

/** Tap stepper — one value on a hole card (par, score, putts).
 *  No keyboard: on a phone the scorecard is tapped, not typed.
 *  `display` is "—" for a blank value (putts, not entered yet). */
function Stepper({
  label,
  display,
  downLabel,
  upLabel,
  downDisabled,
  upDisabled,
  onDown,
  onUp,
}: {
  label: string;
  display: string;
  downLabel: string;
  upLabel: string;
  downDisabled: boolean;
  upDisabled: boolean;
  onDown: () => void;
  onUp: () => void;
}) {
  return (
    <div className="min-w-0">
      <span className="label mb-1 block text-center">{label}</span>
      <div className="flex items-center justify-center gap-1">
        <button
          type="button"
          aria-label={downLabel}
          disabled={downDisabled}
          onClick={onDown}
          className="stepper-btn"
        >
          −
        </button>
        <span className="w-8 text-center text-base font-bold text-slate-900">{display}</span>
        <button
          type="button"
          aria-label={upLabel}
          disabled={upDisabled}
          onClick={onUp}
          className="stepper-btn"
        >
          +
        </button>
      </div>
    </div>
  );
}

function RoundFormInner({
  pupilId,
  pupilLabel,
  handicap,
  viewerId,
  edit,
  onDone,
  bare = false,
  onReset,
}: {
  pupilId: string;
  pupilLabel: string;
  handicap: number | null;
  /** The signed-in viewer — scopes the stored SG benchmark to
   *  their account (see sg-benchmark-toggle). */
  viewerId?: string | null;
  edit?: RoundEdit;
  onDone?: () => void;
  bare?: boolean;
  onReset: () => void;
}) {
  const isEdit = edit != null;
  // Edit mode locks to the hole-by-hole form, pre-filled from the
  // saved holes; add mode starts on Quick totals, blank.
  const [state, action] = useFormState<Stage6Result, FormData>(
    isEdit ? updateRoundHoles : logRound,
    { ok: false },
  );
  const [mode, setMode] = useState<"totals" | "holes">(isEdit ? "holes" : "totals");
  const [holes, setHoles] = useState(isEdit ? String(edit.holes.length) : "18");
  const [holeStart, setHoleStart] = useState(
    isEdit ? Math.min(...edit.holes.map((h) => h.hole_number)) : 1,
  );
  const [entries, setEntries] = useState<HoleEntry[]>(() =>
    isEdit
      ? edit.holes.map((h) => ({
          hole: h.hole_number,
          par: h.par,
          score: h.score,
          putts: h.putts,
          fairway: h.fairway,
          penalties: h.penalties,
          // Keep a tapped GIR override: when the saved GIR is not
          // the derived one, it was overridden — re-apply it.
          girOverride:
            h.gir !== deriveGir(h.par, h.score, h.putts) ? h.gir : null,
        }))
      : makeHoles(18, 1),
  );
  /** Holes whose score/putts/par/GIR come from finished shots. */
  const derivedHoles = new Set(edit?.derivedHoles ?? []);
  /** Shots entered inline per hole, not saved until the round is. */
  const [pendingShots, setPendingShots] = useState<Record<number, PendingShot[]>>({});
  const [expandedShotsHole, setExpandedShotsHole] = useState<number | null>(null);
  const tempIdRef = useRef(1);
  /** Client-side save block (blank putts) — the server re-checks. */
  const [clientError, setClientError] = useState<string | null>(null);

  const holeCount = Number(holes);

  const totals = useMemo(() => {
    const scoresMissing = entries.filter((h) => h.score == null).length;
    const gross = entries.reduce((s, h) => s + (h.score ?? 0), 0);
    const par = entries.reduce((s, h) => s + h.par, 0);
    const putts = entries.reduce((s, h) => s + (h.putts ?? 0), 0);
    const puttsMissing = entries.filter((h) => h.putts == null).length;
    const gir = entries.filter(girOf).length;
    const inPlay = entries.filter((h) => h.par !== 3).length;
    const hit = entries.filter((h) => h.fairway === "hit").length;
    return { gross, par, putts, puttsMissing, scoresMissing, gir, inPlay, hit, vsPar: gross - par };
  }, [entries]);

  /** Pending shots as the server expects them (`shots_json`). */
  const shotsJson = useMemo(
    () =>
      JSON.stringify(
        Object.entries(pendingShots).flatMap(([holeNumber, shots]) =>
          shots.map((s) => ({
            hole_number: Number(holeNumber),
            club: s.club,
            start_distance_yards: s.start_distance_yards,
            start_lie: s.start_lie,
            finish_distance_yards: s.finish_distance_yards,
            hole_par: s.hole_par,
            hole_length_yards: s.hole_length_yards,
          })),
        ),
      ),
    [pendingShots],
  );

  function changeHoles(next: string, start: number) {
    setHoles(next);
    setHoleStart(start);
    setEntries(makeHoles(Number(next), start));
    setPendingShots({});
    setExpandedShotsHole(null);
  }

  function updateHole(index: number, patch: Partial<HoleEntry>) {
    setClientError(null);
    setEntries((prev) =>
      prev.map((h, i) => {
        if (i !== index) return h;
        const next = { ...h, ...patch };
        // Putts can never be more than the score on the hole
        // (only when the score is entered — a blank score
        // leaves the putts alone).
        if (next.score != null && next.putts != null && next.putts > next.score) next.putts = next.score;
        // No fairway in play on a par 3.
        if (next.par === 3) next.fairway = null;
        return next;
      }),
    );
  }

  function addPendingShot(holeNumber: number, shot: Omit<PendingShot, "tempId">) {
    const tempId = tempIdRef.current++;
    setPendingShots((prev) => ({
      ...prev,
      [holeNumber]: [...(prev[holeNumber] ?? []), { ...shot, tempId }],
    }));
  }

  function removePendingShot(holeNumber: number, tempId: number) {
    setPendingShots((prev) => ({
      ...prev,
      [holeNumber]: (prev[holeNumber] ?? []).filter((s) => s.tempId !== tempId),
    }));
  }

  if (state.ok) {
    return (
      <div className="rounded-xl bg-masters-50 px-4 py-3 text-sm text-masters-800">
        <p className="font-semibold">
          {isEdit
            ? `Round from ${state.savedLabel} updated.`
            : `Round from ${state.savedLabel} saved for ${pupilLabel}.`}
        </p>
        <p className="mt-1">
          Score vs par, greens, fairways, putts and Strokes Gained-style
          putting are in the averages above.
        </p>
        {isEdit ? (
          <button type="button" onClick={() => onDone?.()} className="btn-secondary mt-3 w-auto px-4 py-2">
            Done
          </button>
        ) : (
          <button type="button" onClick={onReset} className="btn-secondary mt-3 w-auto px-4 py-2">
            Add another round
          </button>
        )}
      </div>
    );
  }

  return (
    <form
      action={action}
      className={bare ? "space-y-3" : "card box-dark space-y-3"}
      onSubmit={(e) => {
        // Scores and putts must be entered on every hole — blank
        // blocks the save (0 putts is valid and passes). The
        // server re-checks.
        if (mode === "holes") {
          const missingPutts = entries.filter((h) => h.putts == null).length;
          const missingScores = entries.filter((h) => h.score == null).length;
          if (missingPutts > 0 || missingScores > 0) {
            e.preventDefault();
            const parts = [];
            if (missingScores > 0)
              parts.push(
                `the score on ${missingScores} hole${missingScores === 1 ? "" : "s"}`,
              );
            if (missingPutts > 0)
              parts.push(
                `the putts on ${missingPutts} hole${missingPutts === 1 ? "" : "s"}`,
              );
            setClientError(
              `Enter ${parts.join(" and ")} before saving — 0 putts counts (for example holed out from off the green).`,
            );
          }
        }
      }}
    >
      {bare ? null : (
        <h2 className="font-display text-xl text-masters-800">
          {isEdit ? `Edit holes — ${pupilLabel}` : `Add a round for ${pupilLabel}`}
        </h2>
      )}
      <input type="hidden" name="pupil_id" value={pupilId} />
      {isEdit ? <input type="hidden" name="round_id" value={edit.roundId} /> : null}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="round-date">Date</label>
          <input
            id="round-date"
            name="round_date"
            type="date"
            className="input"
            required
            defaultValue={
              isEdit ? edit.roundDate : new Date().toISOString().slice(0, 10)
            }
          />
        </div>
        <div>
          <label className="label" htmlFor="round-course">Course</label>
          <input
            id="round-course"
            name="course"
            className="input"
            placeholder="e.g. Normanton Golf Club"
            defaultValue={isEdit ? edit.course : undefined}
          />
        </div>
        {isEdit ? (
          <div>
            <p className="label">Holes</p>
            <p className="input flex items-center bg-slate-50 text-slate-600">
              {holes} holes
              {holes === "9" ? (holeStart === 10 ? " · Back 9" : " · Front 9") : ""}
            </p>
          </div>
        ) : (
          <div>
            <label className="label" htmlFor="round-holes">Holes</label>
            <select
              id="round-holes"
              name="holes"
              className="input"
              value={holes}
              onChange={(e) => changeHoles(e.target.value, 1)}
            >
              <option value="18">18 holes</option>
              <option value="9">9 holes</option>
            </select>
          </div>
        )}
        {!isEdit && holes === "9" ? (
          <div>
            <span className="label">Which 9?</span>
            <div className="flex gap-2">
              {([1, 10] as const).map((start) => (
                <button
                  key={start}
                  type="button"
                  onClick={() => changeHoles("9", start)}
                  aria-pressed={holeStart === start}
                  className={`flex-1 rounded-lg border px-3 py-2 text-sm font-semibold ${
                    holeStart === start
                      ? "border-masters-600 bg-masters-600 text-white"
                      : "border-slate-300 bg-white text-slate-700"
                  }`}
                >
                  {start === 1 ? "Front 9" : "Back 9"}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {isEdit ? null : (
        <div className="flex rounded-full bg-slate-100 p-1" role="group" aria-label="Entry mode">
          {(["totals", "holes"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
              className={`flex-1 rounded-full px-3 py-1.5 text-sm font-semibold ${
                mode === m ? "bg-masters-600 text-white" : "text-slate-600"
              }`}
            >
              {m === "totals" ? "Quick totals" : "Hole by hole"}
            </button>
          ))}
        </div>
      )}

      {mode === "totals" ? (
        <div className="grid grid-cols-2 gap-3">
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
      ) : (
        <>
          <input type="hidden" name="entry_mode" value="hole-by-hole" />
          <input type="hidden" name="hole_start" value={holeStart} />
          <input
            type="hidden"
            name="holes_json"
            value={JSON.stringify(
              entries.map((h) => ({
                hole_number: h.hole,
                par: h.par,
                score: h.score,
                putts: h.putts,
                gir: girOf(h),
                fairway: h.fairway,
                penalties: h.penalties,
              })),
            )}
          />
          {isEdit ? null : <input type="hidden" name="shots_json" value={shotsJson} />}
          <div className="rounded-xl bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-800">
            Gross{" "}
            {totals.scoresMissing > 0 ? (
              <>— ({totals.scoresMissing} score{totals.scoresMissing === 1 ? "" : "s"} to enter)</>
            ) : (
              <>
                {totals.gross} ({totals.vsPar > 0 ? "+" : ""}
                {totals.vsPar} vs par {totals.par})
              </>
            )}{" "}
            · Putts{" "}
            {totals.puttsMissing > 0
              ? "—"
              : totals.putts}
            {totals.puttsMissing > 0 ? ` (${totals.puttsMissing} to enter)` : ""} · GIR{" "}
            {totals.gir}/{holeCount} · Fairways {totals.hit}/{totals.inPlay} · SG
            putting{" "}
            {totals.puttsMissing > 0
              ? "—"
              : formatSg(sgPuttingStyle(totals.putts, holeCount))}
          </div>
          {derivedHoles.size > 0 ? (
            <p className="rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-600">
              Holes {[...derivedHoles].sort((a, b) => a - b).join(", ")} are derived from shots — edit the shots to change them. Fairway and penalties can still be changed here.
            </p>
          ) : null}
          <div className="space-y-3">
            {entries.map((h, i) => {
              const gir = girOf(h);
              const holeShots = pendingShots[h.hole] ?? [];
              const shotsExpanded = expandedShotsHole === h.hole;
              const derived = derivedHoles.has(h.hole);
              const scoreVal = h.score ?? h.par;
              return (
                <article
                  key={h.hole}
                  className="rounded-xl border border-slate-200 bg-white p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-base font-bold text-slate-900">Hole {h.hole}</p>
                    <button
                      type="button"
                      aria-label={`Green in regulation, hole ${h.hole} — tap to change`}
                      aria-pressed={gir}
                      disabled={derived}
                      onClick={() => updateHole(i, { girOverride: gir ? false : true })}
                      title="Tap to change — GIR is worked out from score and putts"
                      className={`rounded-md px-2 py-1 text-xs font-bold ${
                        gir
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {gir ? "GIR" : "No GIR"}
                    </button>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <Stepper
                      label="Par"
                      display={String(h.par)}
                      downLabel={`Par down, hole ${h.hole}`}
                      upLabel={`Par up, hole ${h.hole}`}
                      downDisabled={derived || h.par <= 3}
                      upDisabled={derived || h.par >= 5}
                      onDown={() => updateHole(i, { par: h.par - 1 })}
                      onUp={() => updateHole(i, { par: h.par + 1 })}
                    />
                    <Stepper
                      label="Score"
                      display={h.score == null ? "—" : String(h.score)}
                      downLabel={`Score down, hole ${h.hole}`}
                      upLabel={`Score up, hole ${h.hole}`}
                      downDisabled={derived || scoreVal <= 1}
                      upDisabled={derived || scoreVal >= 15}
                      onDown={() => updateHole(i, { score: Math.max(1, scoreVal - 1) })}
                      onUp={() => updateHole(i, { score: Math.min(15, scoreVal + 1) })}
                    />
                    <Stepper
                      label="Putts"
                      display={h.putts == null ? "—" : String(h.putts)}
                      downLabel={`Putts down, hole ${h.hole}`}
                      upLabel={`Putts up, hole ${h.hole}`}
                      downDisabled={derived || h.putts == null}
                      upDisabled={
                        derived ||
                        h.putts === 6 ||
                        (h.score != null && h.putts != null && h.putts >= h.score)
                      }
                      onDown={() => {
                        if (h.putts == null) return;
                        updateHole(i, {
                          putts:
                            h.putts === 1 ? 0 : h.putts === 0 ? null : h.putts - 1,
                        });
                      }}
                      onUp={() =>
                        updateHole(i, {
                          putts: h.putts == null ? 1 : Math.min(6, h.putts + 1),
                        })
                      }
                    />
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-700">Fairway</span>
                    {h.par === 3 ? (
                      <span className="text-sm text-slate-400">—</span>
                    ) : (
                      <span className="flex gap-1">
                        {(
                          [
                            ["hit", "Hit"],
                            ["left", "L"],
                            ["right", "R"],
                          ] as const
                        ).map(([value, label]) => (
                          <button
                            key={value}
                            type="button"
                            aria-label={`Fairway ${label}, hole ${h.hole}`}
                            aria-pressed={h.fairway === value}
                            onClick={() =>
                              updateHole(i, {
                                fairway: h.fairway === value ? null : value,
                              })
                            }
                            className={`rounded-md border px-3 py-2 text-xs font-semibold ${
                              h.fairway === value
                                ? "border-masters-600 bg-masters-600 text-white"
                                : "border-slate-300 bg-white text-slate-600"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </span>
                    )}
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-700">Penalties</span>
                    <span className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Penalties down, hole ${h.hole}`}
                        disabled={h.penalties <= 0}
                        onClick={() =>
                          updateHole(i, { penalties: Math.max(0, h.penalties - 1) })
                        }
                        className="stepper-btn"
                      >
                        −
                      </button>
                      <span className="w-6 text-center text-base font-bold text-slate-900">
                        {h.penalties}
                      </span>
                      <button
                        type="button"
                        aria-label={`Penalties up, hole ${h.hole}`}
                        disabled={h.penalties >= 4}
                        onClick={() =>
                          updateHole(i, { penalties: Math.min(4, h.penalties + 1) })
                        }
                        className="stepper-btn"
                      >
                        +
                      </button>
                    </span>
                  </div>
                  {isEdit ? null : (
                    <div className="mt-3 border-t border-slate-100 pt-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedShotsHole(shotsExpanded ? null : h.hole)
                        }
                        aria-expanded={shotsExpanded}
                        className="text-xs font-semibold text-masters-700 underline"
                      >
                        {holeShots.length > 0
                          ? `Shots (${holeShots.length}) ${shotsExpanded ? "▾" : "▸"}`
                          : `+ Shots ${shotsExpanded ? "▾" : "▸"}`}
                      </button>
                      {shotsExpanded ? (
                        <div className="mt-2 rounded-xl bg-slate-50 px-3 py-3">
                          <PendingHoleShots
                            hole={h.hole}
                            holePar={h.par}
                            holeLength={holeShots[0]?.hole_length_yards ?? null}
                            shots={holeShots}
                            handicap={handicap}
                            viewerId={viewerId ?? null}
                            onAdd={(shot) => addPendingShot(h.hole, shot)}
                            onRemove={(tempId) => removePendingShot(h.hole, tempId)}
                          />
                        </div>
                      ) : null}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
          <p className="text-xs text-slate-500">
            {isEdit
              ? "Change what differs — the totals above update as you go. Holes with finished shots show their shot-derived score and putts, which cannot be changed here; edit the shots on the scorecard to change them."
              : "One card per hole — tap − / + to change par, score and putts, no keyboard. Score starts at par. Putts start blank: tap + to enter them on every hole (0 counts, for example holed out from off the green — tap + then − to reach 0, and − again to clear). GIR is worked out from score and putts; tap it to override. Tap “Shots” on a hole to add its shots with the round — once a hole's shots are finished (holed out), its score and putts come from the shots. The totals above update as you go."}
          </p>
        </>
      )}

      <div>
        <label className="label" htmlFor="round-note">Round note (optional)</label>
        <input
          id="round-note"
          name="note"
          className="input"
          placeholder="What decided the score?"
          defaultValue={isEdit ? edit.note : undefined}
        />
      </div>
      <p className="text-xs text-slate-500">
        Strokes Gained-style putting is worked out from putts against the
        benchmark — 32 putts for 18 holes, 16 for 9. It is a simple
        benchmark comparison, not official Strokes Gained.
      </p>
      {clientError ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{clientError}</p>
      ) : null}
      {state.error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
      ) : null}
      <SubmitButton
        className="btn-primary"
        pendingLabel={isEdit ? "Saving changes…" : "Saving round…"}
      >
        {isEdit ? "Save changes" : "Save round"}
      </SubmitButton>
    </form>
  );
}
