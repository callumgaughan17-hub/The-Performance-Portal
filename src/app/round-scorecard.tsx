"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { HoleShots } from "@/app/hole-shots";
import RoundForm from "@/app/round-form";
import { handicapLabel, useSgBenchmark } from "@/app/sg-benchmark-toggle";
import {
  deriveHoleFromShots,
  formatSg,
  shotsByHole,
  summariseRoundHoles,
  type RoundHoleRow,
  type RoundRow,
  type RoundShotRow,
} from "@/lib/practice";
import { roundSG } from "@/lib/strokes-gained";
import {
  SG_CATEGORY_LABELS,
  suggestedDrillsForCategory,
  weakestCategoryWithShots,
  type DrillRow,
} from "@/lib/round-drills";

/**
 * The expandable "Hole by hole" scorecard for a saved round —
 * the same table as before (per-hole par, score, putts, GIR,
 * fairway, penalties; Out/In totals on 18-hole rounds; par
 * 3/4/5 splits), with two additions:
 *
 *  - an SG column: the hole's strokes gained from its shots,
 *    against the shared benchmark (same as the Performance
 *    page). Holes without shots show "—".
 *  - every hole row expands: tap "Shots" to see that hole's
 *    shots and add, edit or delete them inline. Saving shots
 *    updates the hole (score and putts come from the shots
 *    once the hole is finished).
 *
 * The "Add shots — strokes gained" link is gone: this is the
 * one way in for holed rounds. Totals-only rounds (no hole
 * rows) still use the standalone shots page.
 */
export default function RoundScorecard({
  round,
  holes,
  shots,
  pupilId,
  pupilLabel,
  handicap,
  viewerId,
  drills,
  drillsHref,
  canEdit,
}: {
  round: RoundRow;
  holes: RoundHoleRow[];
  shots: RoundShotRow[];
  pupilId: string;
  pupilLabel?: string;
  handicap?: number | null;
  /** The signed-in viewer — scopes the stored SG benchmark to
   *  their account (see sg-benchmark-toggle). */
  viewerId?: string | null;
  /** The drill library — for the weakest-category suggestion. */
  drills?: DrillRow[];
  /** The drill-library link for this viewer (practice page, #drill-library). */
  drillsHref?: string;
  /** Same permission as deleting the round: the pupil
   *  themselves, or their coach. */
  canEdit?: boolean;
}) {
  const { benchmark } = useSgBenchmark(handicap ?? null, viewerId ?? null);
  const [expandedHole, setExpandedHole] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const summary = summariseRoundHoles(holes);
  const byHole = useMemo(() => shotsByHole(shots), [shots]);
  const sg = useMemo(
    () => roundSG(shots, benchmark, handicap ?? null),
    [shots, benchmark, handicap],
  );
  const sgByHole = useMemo(
    () => new Map((sg?.holes ?? []).map((h) => [h.hole, h])),
    [sg],
  );
  const frontCount = holes.filter((h) => h.hole_number <= 9).length;
  const backCount = holes.filter((h) => h.hole_number > 9).length;
  const frontSg = holes
    .filter((h) => h.hole_number <= 9)
    .reduce((s, h) => s + (sgByHole.get(h.hole_number)?.sg ?? 0), 0);
  const backSg = holes
    .filter((h) => h.hole_number > 9)
    .reduce((s, h) => s + (sgByHole.get(h.hole_number)?.sg ?? 0), 0);
  const frontHasSg = holes.some(
    (h) => h.hole_number <= 9 && sgByHole.has(h.hole_number),
  );
  const backHasSg = holes.some(
    (h) => h.hole_number > 9 && sgByHole.has(h.hole_number),
  );
  const benchmarkName =
    benchmark === "scratch"
      ? "scratch"
      : benchmark === "tour"
        ? "PGA Tour"
        : handicapLabel(handicap ?? null);
  // Weakest SG category in this round, among categories that had
  // shots — with drills to work on. Display-only: the links open
  // the drill library on the practice page, they assign nothing.
  const weakest = sg ? weakestCategoryWithShots(sg.byCategory, shots) : null;
  const weakestDrills =
    weakest && drills ? suggestedDrillsForCategory(weakest, drills) : [];
  // Holes whose score/putts/par/GIR come from finished shots —
  // the edit form disables those fields for them.
  const derivedHoles = useMemo(
    () =>
      holes
        .filter((h) => deriveHoleFromShots(byHole.get(h.hole_number) ?? []) != null)
        .map((h) => h.hole_number),
    [holes, byHole],
  );

  return (
    <>
      <details className="mt-2">
      <summary className="cursor-pointer text-sm font-semibold text-masters-700 underline">
        Hole by hole
      </summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="text-left text-xs font-bold tracking-wide text-slate-500">
              <th className="py-1 pr-2">Hole</th>
              <th className="py-1 pr-2">Par</th>
              <th className="py-1 pr-2">Score</th>
              <th className="py-1 pr-2">Putts</th>
              <th className="py-1 pr-2">GIR</th>
              <th className="py-1 pr-2">Fairway</th>
              <th className="py-1 pr-2">Pen.</th>
              <th className="py-1 pr-2">SG</th>
              <th className="py-1">Shots</th>
            </tr>
          </thead>
          <tbody>
            {holes.map((h) => {
              const holeShots = byHole.get(h.hole_number) ?? [];
              const holeSg = sgByHole.get(h.hole_number);
              const expanded = expandedHole === h.hole_number;
              return [
                <tr key={h.hole_number} className="border-t border-slate-100">
                  <td className="py-1 pr-2 font-semibold">{h.hole_number}</td>
                  <td className="py-1 pr-2">{h.par}</td>
                  <td className="py-1 pr-2 font-semibold">
                    {h.score}
                    <span className="font-normal text-slate-500">
                      {" "}
                      ({h.score - h.par > 0 ? "+" : ""}
                      {h.score - h.par})
                    </span>
                  </td>
                  <td className="py-1 pr-2">{h.putts}</td>
                  <td className="py-1 pr-2">{h.gir ? "✓" : "—"}</td>
                  <td className="py-1 pr-2">
                    {h.par === 3
                      ? "—"
                      : h.fairway === "hit"
                        ? "Hit"
                        : h.fairway === "left"
                          ? "Left"
                          : h.fairway === "right"
                            ? "Right"
                            : "—"}
                  </td>
                  <td className="py-1 pr-2">{h.penalties > 0 ? h.penalties : "—"}</td>
                  <td
                    className={`py-1 pr-2 font-semibold ${
                      holeSg == null ? "" : holeSg.sg >= 0 ? "text-masters-700" : "text-red-600"
                    }`}
                  >
                    {holeSg == null ? "—" : formatSg(holeSg.sg)}
                  </td>
                  <td className="py-1">
                    <button
                      type="button"
                      onClick={() => setExpandedHole(expanded ? null : h.hole_number)}
                      aria-expanded={expanded}
                      className="text-xs font-semibold text-masters-700 underline"
                    >
                      {holeShots.length > 0
                        ? `Shots (${holeShots.length}) ${expanded ? "▾" : "▸"}`
                        : `+ Shots ${expanded ? "▾" : "▸"}`}
                    </button>
                  </td>
                </tr>,
                expanded ? (
                  <tr key={`${h.hole_number}-shots`}>
                    <td colSpan={9} className="bg-slate-50 px-3 py-3">
                      <HoleShots
                        roundId={round.id}
                        hole={h.hole_number}
                        holePar={h.par}
                        holeLength={holeShots[0]?.hole_length_yards ?? null}
                        shots={holeShots}
                        pupilId={pupilId}
                        handicap={handicap ?? null}
                        viewerId={viewerId ?? null}
                      />
                    </td>
                  </tr>
                ) : null,
              ];
            })}
            {frontCount > 0 && backCount > 0 ? (
              <>
                <tr className="border-t border-slate-200 font-semibold">
                  <td className="py-1 pr-2">Out</td>
                  <td className="py-1 pr-2">{summary.front.par}</td>
                  <td className="py-1 pr-2">
                    {summary.front.gross} (
                    {summary.front.gross - summary.front.par > 0 ? "+" : ""}
                    {summary.front.gross - summary.front.par})
                  </td>
                  <td className="py-1 pr-2">{summary.front.putts}</td>
                  <td className="py-1 pr-2">
                    {summary.front.gir}/{frontCount}
                  </td>
                  <td className="py-1 pr-2" colSpan={2} />
                  <td
                    className={`py-1 pr-2 ${
                      frontHasSg ? (frontSg >= 0 ? "text-masters-700" : "text-red-600") : ""
                    }`}
                  >
                    {frontHasSg ? formatSg(frontSg) : "—"}
                  </td>
                  <td className="py-1" />
                </tr>
                <tr className="border-t border-slate-200 font-semibold">
                  <td className="py-1 pr-2">In</td>
                  <td className="py-1 pr-2">{summary.back.par}</td>
                  <td className="py-1 pr-2">
                    {summary.back.gross} (
                    {summary.back.gross - summary.back.par > 0 ? "+" : ""}
                    {summary.back.gross - summary.back.par})
                  </td>
                  <td className="py-1 pr-2">{summary.back.putts}</td>
                  <td className="py-1 pr-2">
                    {summary.back.gir}/{backCount}
                  </td>
                  <td className="py-1 pr-2" colSpan={2} />
                  <td
                    className={`py-1 pr-2 ${
                      backHasSg ? (backSg >= 0 ? "text-masters-700" : "text-red-600") : ""
                    }`}
                  >
                    {backHasSg ? formatSg(backSg) : "—"}
                  </td>
                  <td className="py-1" />
                </tr>
              </>
            ) : null}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-sm text-slate-600">
        {([3, 4, 5] as const)
          .map((par) => {
            const b = summary.byPar[par];
            if (b.holes === 0) return null;
            const avgScore = (b.gross / b.holes).toFixed(1);
            const girPct = Math.round((b.gir / b.holes) * 100);
            const fw =
              par === 3 ? null : ` · Fairways ${b.fairwaysHit}/${b.fairwaysInPlay}`;
            return `Par ${par}s: ${avgScore} avg over ${b.holes} hole${b.holes === 1 ? "" : "s"} · GIR ${girPct}%${fw ?? ""}`;
          })
          .filter(Boolean)
          .join(" · ")}
      </p>
      {weakest && weakestDrills.length > 0 && drillsHref ? (
        <p className="mt-1 text-sm text-slate-600">
          Weakest in this round:{" "}
          <span className="font-semibold text-slate-900">
            {SG_CATEGORY_LABELS[weakest]} ({formatSg(sg!.byCategory[weakest])})
          </span>{" "}
          — try{" "}
          {weakestDrills.map((d, i) => (
            <span key={d.id}>
              {i > 0 ? " · " : ""}
              <Link href={drillsHref} className="font-semibold text-masters-700 underline">
                {d.title}
              </Link>
            </span>
          ))}
        </p>
      ) : null}
      <p className="mt-1 text-xs text-slate-500">
        {shots.length > 0 ? (
          <>
            Hole SG is against {benchmarkName} — the same benchmark as the
            Performance &amp; stats page. Tap “Shots” on a hole to see or add its shots.
          </>
        ) : (
          <>
            Tap “Shots” on a hole to add its shots — once a hole is finished
            (holed out), its score and putts come from the shots.
          </>
        )}
      </p>
      </details>
      {canEdit && holes.length > 0 ? (
        <p className="mt-1">
          <button
            type="button"
            onClick={() => setEditing(!editing)}
            aria-expanded={editing}
            className="text-sm font-semibold text-masters-700 underline"
          >
            {editing ? "Close editor ▾" : "Edit holes"}
          </button>
        </p>
      ) : null}
      {editing ? (
        <div className="mt-3">
          <RoundForm
            pupilId={pupilId}
            pupilLabel={pupilLabel ?? "this pupil"}
            handicap={handicap ?? null}
            viewerId={viewerId ?? null}
            edit={{
              roundId: round.id,
              roundDate: round.round_date,
              course: round.course,
              note: round.note,
              holes,
              derivedHoles,
            }}
            onDone={() => setEditing(false)}
          />
        </div>
      ) : null}
    </>
  );
}
