"use client";

import { useMemo, useState } from "react";
import { useFormState } from "react-dom";
import { logRound, type Stage6Result } from "@/app/actions-stage6";
import { SubmitButton } from "@/app/submit-button";
import { deriveGir, formatSg, sgPuttingStyle } from "@/lib/practice";

/**
 * Add a round — two modes, one form.
 *
 * "Quick totals" is the form as it always was: date, course, 9 or
 * 18 holes, gross score, par, greens, putts, fairways, note.
 *
 * "Hole by hole" is a scorecard: 18 holes, or 9 with a front/back
 * choice. Per hole: par (defaults to 4), score, putts, fairway
 * buttons (disabled on par 3s), penalties. GIR is derived per hole
 * (green reached in score − putts strokes, GIR when that is ≤
 * par − 2) and shown as a badge you can tap to override. Totals
 * are worked out live from the holes and shown above the card;
 * the server re-works them out from the holes on save, so the
 * totals row can never disagree with the scorecard.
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

type Fairway = "hit" | "left" | "right" | null;

type HoleEntry = {
  hole: number;
  par: number;
  score: number;
  putts: number;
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
    putts: 2,
    fairway: null,
    penalties: 0,
    girOverride: null,
  }));
}

function girOf(h: HoleEntry): boolean {
  return h.girOverride ?? deriveGir(h.par, h.score, h.putts);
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
  const [mode, setMode] = useState<"totals" | "holes">("totals");
  const [holes, setHoles] = useState("18");
  const [holeStart, setHoleStart] = useState(1);
  const [entries, setEntries] = useState<HoleEntry[]>(() => makeHoles(18, 1));

  const holeCount = Number(holes);

  const totals = useMemo(() => {
    const gross = entries.reduce((s, h) => s + h.score, 0);
    const par = entries.reduce((s, h) => s + h.par, 0);
    const putts = entries.reduce((s, h) => s + h.putts, 0);
    const gir = entries.filter(girOf).length;
    const inPlay = entries.filter((h) => h.par !== 3).length;
    const hit = entries.filter((h) => h.fairway === "hit").length;
    return { gross, par, putts, gir, inPlay, hit, vsPar: gross - par };
  }, [entries]);

  function changeHoles(next: string, start: number) {
    setHoles(next);
    setHoleStart(start);
    setEntries(makeHoles(Number(next), start));
  }

  function updateHole(index: number, patch: Partial<HoleEntry>) {
    setEntries((prev) =>
      prev.map((h, i) => {
        if (i !== index) return h;
        const next = { ...h, ...patch };
        // Putts can never be more than the score on the hole.
        if (next.putts > next.score) next.putts = next.score;
        // No fairway in play on a par 3.
        if (next.par === 3) next.fairway = null;
        return next;
      }),
    );
  }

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
            onChange={(e) => changeHoles(e.target.value, 1)}
          >
            <option value="18">18 holes</option>
            <option value="9">9 holes</option>
          </select>
        </div>
        {holes === "9" ? (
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
          <div className="rounded-xl bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-800">
            Gross {totals.gross} ({totals.vsPar > 0 ? "+" : ""}
            {totals.vsPar} vs par {totals.par}) · Putts {totals.putts} · GIR{" "}
            {totals.gir}/{holeCount} · Fairways {totals.hit}/{totals.inPlay} · SG
            putting {formatSg(sgPuttingStyle(totals.putts, holeCount))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="text-left text-xs font-bold tracking-wide text-slate-500">
                  <th className="py-1 pr-2">Hole</th>
                  <th className="py-1 pr-2">Par</th>
                  <th className="py-1 pr-2">Score</th>
                  <th className="py-1 pr-2">Putts</th>
                  <th className="py-1 pr-2">Fairway</th>
                  <th className="py-1 pr-2">Pen.</th>
                  <th className="py-1">GIR</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((h, i) => {
                  const gir = girOf(h);
                  return (
                    <tr key={h.hole} className="border-t border-slate-100">
                      <td className="py-1.5 pr-2 font-semibold text-slate-900">{h.hole}</td>
                      <td className="py-1.5 pr-2">
                        <select
                          aria-label={`Par, hole ${h.hole}`}
                          className="input w-14 px-1 py-1 text-center"
                          value={h.par}
                          onChange={(e) => updateHole(i, { par: Number(e.target.value) })}
                        >
                          <option value={3}>3</option>
                          <option value={4}>4</option>
                          <option value={5}>5</option>
                        </select>
                      </td>
                      <td className="py-1.5 pr-2">
                        <input
                          aria-label={`Score, hole ${h.hole}`}
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={15}
                          className="input w-14 px-1 py-1 text-center"
                          value={h.score}
                          onChange={(e) =>
                            updateHole(i, { score: Math.max(1, Number(e.target.value) || 1) })
                          }
                        />
                      </td>
                      <td className="py-1.5 pr-2">
                        <input
                          aria-label={`Putts, hole ${h.hole}`}
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={6}
                          className="input w-14 px-1 py-1 text-center"
                          value={h.putts}
                          onChange={(e) =>
                            updateHole(i, { putts: Math.max(0, Number(e.target.value) || 0) })
                          }
                        />
                      </td>
                      <td className="py-1.5 pr-2">
                        {h.par === 3 ? (
                          <span className="text-slate-400">—</span>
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
                                className={`rounded-md border px-2 py-1 text-xs font-semibold ${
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
                      </td>
                      <td className="py-1.5 pr-2">
                        <input
                          aria-label={`Penalties, hole ${h.hole}`}
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={4}
                          className="input w-12 px-1 py-1 text-center"
                          value={h.penalties}
                          onChange={(e) =>
                            updateHole(i, { penalties: Math.max(0, Number(e.target.value) || 0) })
                          }
                        />
                      </td>
                      <td className="py-1.5">
                        <button
                          type="button"
                          aria-label={`Green in regulation, hole ${h.hole} — tap to change`}
                          aria-pressed={gir}
                          onClick={() =>
                            updateHole(i, { girOverride: gir ? false : true })
                          }
                          title="Tap to change — GIR is worked out from score and putts"
                          className={`rounded-md px-2 py-1 text-xs font-bold ${
                            gir
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {gir ? "GIR" : "—"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">
            Score and putts start at par and 2 — change what differs. GIR
            is worked out from score and putts; tap it to override. The
            totals above update as you go.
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
