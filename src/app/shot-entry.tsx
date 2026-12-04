"use client";

import { useEffect, useMemo, useState } from "react";
import { useFormState } from "react-dom";
import Link from "next/link";
import { deleteRoundShot, saveRoundShot, type RoundShotResult } from "@/app/actions-round-shots";
import { SubmitButton } from "@/app/submit-button";
import SectionHeading from "@/app/section-heading";
import { handicapLabel, SgBenchmarkToggle, useSgBenchmark } from "@/app/sg-benchmark-toggle";
import { fmtHcp } from "@/lib/combine";
import { formatSg, SHOT_CLUBS, shotsByHole, type RoundShotRow } from "@/lib/practice";
import {
  defaultHoleLength,
  roundShotSG,
  type RoundShotInput,
} from "@/lib/strokes-gained";

/**
 * Shot-by-shot entry for one round. Pick a hole, see its shots in
 * order with the strokes gained on each, add the next one — the
 * form prefills everything sensible (tee shot: hole length and
 * Driver; later shots: the previous finish distance and lie; a
 * finish within 20 yards suggests the putter). Par and an optional
 * hole length are set per hole; tee strokes gained from the
 * par-based default length is an estimate. A hole without a
 * holed-out shot is allowed and shown as unfinished.
 *
 * Running SG is worked out here, in the browser, against the
 * benchmark picked in the toggle (persisted in localStorage and
 * shared with the Performance page and the Combine panel) — the
 * same engine as the Performance page. The handicap benchmark is
 * modelled (see strokes-gained.ts).
 */

const LIES = [
  { value: "tee", label: "Tee" },
  { value: "fairway", label: "Fairway" },
  { value: "rough", label: "Rough" },
  { value: "sand", label: "Sand" },
  { value: "recovery", label: "Recovery" },
  { value: "green", label: "Green" },
] as const;

type Prefill = {
  club: string;
  startDistance: string;
  startLie: string;
  finishDistance: string;
  holePar: number;
  holeLength: string;
};

function prefillFor(holeShots: RoundShotRow[], holePar: number, holeLength: number | null): Prefill {
  if (holeShots.length === 0) {
    return {
      club: holePar === 3 ? "7 Iron" : "Driver",
      startDistance: String(holeLength ?? defaultHoleLength(holePar)),
      startLie: "tee",
      finishDistance: "",
      holePar,
      holeLength: holeLength != null ? String(holeLength) : "",
    };
  }
  const prev = holeShots[holeShots.length - 1];
  const onGreen = prev.finish_distance_yards <= 20 && prev.finish_distance_yards > 0;
  return {
    club: onGreen ? "Putter" : "7 Iron",
    startDistance: String(prev.finish_distance_yards),
    startLie: onGreen ? "green" : "fairway",
    finishDistance: "",
    holePar,
    holeLength: holeLength != null ? String(holeLength) : "",
  };
}

export default function ShotEntry({
  round,
  shots,
  pupilId,
  backHref,
  handicap,
}: {
  round: { id: number; round_date: string; course: string; holes: number; gross_score: number; par: number };
  shots: RoundShotRow[];
  pupilId: string;
  backHref: string;
  /** The pupil's stored handicap (Targets & Goals) — null when unset. */
  handicap?: number | null;
}) {
  const { benchmark, setBenchmark } = useSgBenchmark(handicap ?? null);
  const grouped = useMemo(() => shotsByHole(shots), [shots]);
  const holeNumbers = Array.from({ length: round.holes }, (_, i) => i + 1);

  // Default to the first hole without a holed-out shot, else hole 1.
  const defaultHole = useMemo(() => {
    for (const h of holeNumbers) {
      const list = grouped.get(h) ?? [];
      const last = list[list.length - 1];
      if (list.length === 0 || (last && last.finish_distance_yards > 0)) return h;
    }
    return 1;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grouped, round.holes]);

  const [hole, setHole] = useState(defaultHole);
  const [editing, setEditing] = useState<RoundShotRow | null>(null);
  const [state, action] = useFormState<RoundShotResult, FormData>(saveRoundShot, { ok: false });

  const holeShots = grouped.get(hole) ?? [];
  const holePar = holeShots[0]?.hole_par ?? 4;
  const holeLength = holeShots[0]?.hole_length_yards ?? null;

  const [form, setForm] = useState<Prefill>(() => prefillFor(holeShots, holePar, holeLength));
  const [holedOut, setHoledOut] = useState(false);

  // Re-prefill whenever the hole changes, an edit starts, or a save
  // lands (fresh shots arrive as new props after revalidation).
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
      setForm(prefillFor(holeShots, holePar, holeLength));
      setHoledOut(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hole, editing, state.ok, shots]);

  // SG for the selected hole, shot by shot, against the picked
  // benchmark. The putting allowance is split across the hole's
  // putts (see strokes-gained.ts).
  const puttsInHole = Math.max(
    1,
    holeShots.filter((s) => s.start_lie === "green").length,
  );
  const holeSg = useMemo(() => {
    let total = 0;
    const perShot = holeShots.map((s, i) => {
      const value = roundShotSG(
        s as RoundShotInput,
        (holeShots[i + 1] ?? null) as RoundShotInput | null,
        benchmark,
        handicap ?? null,
        puttsInHole,
      );
      total += value;
      return value;
    });
    return { total, perShot };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holeShots, benchmark, handicap, puttsInHole]);

  const lastShot = holeShots[holeShots.length - 1];
  const holeFinished = lastShot != null && lastShot.finish_distance_yards <= 0;

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Shots — hole {hole}</h1>
          <p className="text-sm text-slate-500">
            {round.course || "Course not noted"} · {round.round_date} · {round.gross_score} (
            {round.gross_score - round.par > 0 ? "+" : ""}
            {round.gross_score - round.par} vs par {round.par}
            {round.holes === 9 ? " · 9 holes" : ""})
          </p>
        </div>
        <div className="flex items-center gap-2">
          <SgBenchmarkToggle
            handicap={handicap ?? null}
            benchmark={benchmark}
            onChange={setBenchmark}
          />
          <Link href={backHref} className="text-sm font-semibold text-masters-700 underline">
            ← Back to rounds
          </Link>
        </div>
      </section>

      {/* Hole picker */}
      <section className="card">
        <SectionHeading>Pick a hole</SectionHeading>
        <div className="mt-2 flex flex-wrap gap-2">
          {holeNumbers.map((h) => {
            const list = grouped.get(h) ?? [];
            const done = list.length > 0 && list[list.length - 1]?.finish_distance_yards <= 0;
            return (
              <button
                key={h}
                type="button"
                onClick={() => {
                  setHole(h);
                  setEditing(null);
                }}
                aria-pressed={hole === h}
                className={`min-w-11 rounded-xl px-3 py-2 text-sm font-semibold ${
                  hole === h
                    ? "bg-masters-600 text-white"
                    : done
                      ? "bg-masters-50 text-masters-800"
                      : "bg-slate-100 text-slate-700"
                }`}
              >
                {h}
                {list.length > 0 ? ` · ${list.length}` : ""}
                {done ? " ✓" : ""}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          A tick means the hole was finished (holed out). Tap a hole to see
          its shots and add the next one.
        </p>
      </section>

      {/* Shots on this hole */}
      <section className="card space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <SectionHeading>Hole {hole} — {holeShots.length} shot{holeShots.length === 1 ? "" : "s"}</SectionHeading>
          {holeShots.length > 0 ? (
            <p className="text-sm font-semibold text-slate-700">
              Hole SG (
              {benchmark === "scratch"
                ? "scratch"
                : benchmark === "tour"
                  ? "PGA Tour"
                  : `vs ${fmtHcp(handicap ?? null)} handicap`}
              ):{" "}
              <span className={holeSg.total >= 0 ? "text-masters-700" : "text-red-600"}>
                {formatSg(holeSg.total)}
              </span>
            </p>
          ) : null}
        </div>
        {holeShots.length === 0 ? (
          <p className="text-sm text-slate-500">
            No shots on this hole yet — the tee shot below is prefilled
            with the hole length and a Driver.
          </p>
        ) : (
          <>
            <ul className="divide-y divide-slate-100">
              {holeShots.map((s, i) => (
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
      </section>

      {/* Add / edit a shot */}
      <form action={action} className="card space-y-3">
        <h2 className="font-display text-xl text-masters-800">
          {editing ? `Edit shot ${editing.shot_number} — hole ${hole}` : `Add a shot — hole ${hole}`}
        </h2>
        <input type="hidden" name="pupil_id" value={pupilId} />
        <input type="hidden" name="round_id" value={round.id} />
        <input type="hidden" name="hole_number" value={hole} />
        {editing ? <input type="hidden" name="shot_id" value={editing.id} /> : null}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="hole-par">Par</label>
            <select
              id="hole-par"
              name="hole_par"
              className="input"
              value={form.holePar}
              onChange={(e) => {
                const par = Number(e.target.value);
                setForm((f) => ({
                  ...f,
                  holePar: par,
                  // A new tee shot follows the par: reset its start
                  // distance and club when par changes.
                  ...(holeShots.length === 0
                    ? {
                        club: par === 3 ? "7 Iron" : "Driver",
                        startDistance: String(form.holeLength || defaultHoleLength(par)),
                      }
                    : {}),
                }));
              }}
            >
              <option value={3}>Par 3</option>
              <option value={4}>Par 4</option>
              <option value={5}>Par 5</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="hole-length">
              Hole length (optional)
            </label>
            <input
              id="hole-length"
              name="hole_length_yards"
              type="number"
              inputMode="numeric"
              min={50}
              max={700}
              className="input"
              placeholder={`${defaultHoleLength(form.holePar)} if blank`}
              value={form.holeLength}
              onChange={(e) => {
                const v = e.target.value;
                setForm((f) => ({
                  ...f,
                  holeLength: v,
                  ...(holeShots.length === 0 && v !== ""
                    ? { startDistance: v }
                    : {}),
                }));
              }}
            />
          </div>
          <div>
            <label className="label" htmlFor="shot-club">Club</label>
            <select
              id="shot-club"
              name="club"
              className="input"
              value={form.club}
              onChange={(e) => setForm((f) => ({ ...f, club: e.target.value }))}
            >
              {SHOT_CLUBS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="shot-start-lie">Started from</label>
            <select
              id="shot-start-lie"
              name="start_lie"
              className="input"
              value={form.startLie}
              onChange={(e) => setForm((f) => ({ ...f, startLie: e.target.value }))}
            >
              {LIES.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="shot-start">Start distance (yds)</label>
            <input
              id="shot-start"
              name="start_distance_yards"
              type="number"
              inputMode="decimal"
              min={0}
              max={700}
              step="0.5"
              className="input"
              required
              value={form.startDistance}
              onChange={(e) => setForm((f) => ({ ...f, startDistance: e.target.value }))}
            />
          </div>
          <div>
            <label className="label" htmlFor="shot-finish">Finish distance (yds)</label>
            <input
              id="shot-finish"
              name="finish_distance_yards"
              type="number"
              inputMode="decimal"
              min={0}
              max={700}
              step="0.5"
              className="input"
              required
              disabled={holedOut}
              value={holedOut ? "0" : form.finishDistance}
              onChange={(e) => setForm((f) => ({ ...f, finishDistance: e.target.value }))}
              placeholder="Yards from the pin"
            />
            {/* Disabled inputs are not submitted — carry the 0. */}
            {holedOut ? <input type="hidden" name="finish_distance_yards" value="0" /> : null}
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          <input
            type="checkbox"
            checked={holedOut}
            onChange={(e) => setHoledOut(e.target.checked)}
            className="h-4 w-4 accent-masters-600"
          />
          Holed out — this shot finished the hole
        </label>

        <p className="text-xs text-slate-500">
          Tee strokes gained uses the hole length above (or the par
          default — 160 for a par 3, 400 for a par 4, 530 for a par 5 —
          when blank, and is then an estimate). Distances are yards
          from the pin.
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

      <p className="text-xs leading-5 text-slate-500">
        Strokes gained is worked out against the benchmark picked
        above (Mark Broadie&apos;s expected-strokes tables, same as
        the Performance page) — Scratch, PGA Tour, or your handicap.
        The handicap benchmark is modelled from Broadie&apos;s
        published strokes lost per round, not measured data. Roughly
        two minutes for a full round once you get the rhythm — club,
        distance, finish, next hole.
      </p>
    </div>
  );
}
