"use client";

import { SHOT_CLUBS } from "@/lib/practice";
import { defaultHoleLength } from "@/lib/strokes-gained";

/**
 * The shot form fields, shared by the standalone shot-entry page,
 * the hole-by-hole scorecard (inline per-hole shots) and the
 * hole-by-hole entry form (shots entered with the round). One set
 * of fields, one set of names — the validation lives server-side
 * in saveRoundShot / logRound, so every path saves the same way.
 *
 * Field names are the round_shots columns: hole_par,
 * hole_length_yards, club, start_lie, start_distance_yards,
 * finish_distance_yards. `required` is true on the standalone
 * page and in the scorecard (a real submit), false in the entry
 * form (the fields sit inside the round form — a required field
 * left empty would block saving the round itself).
 *
 * Putts are entered and shown in FEET, not yards — golfers think
 * "a 12-footer", not "4 yards". The draft, the DB and the server
 * validation all stay in yards; only the display converts, at
 * this boundary (ShotFields) and in shotDistanceText for lists.
 * The trigger is the club: a shot with "Putter" is a putt (a putt
 * from the fringe with a putter is still a putt; a wedge from the
 * green is not). Switching clubs mid-edit just re-renders the
 * same yards value in the other unit — nothing is lost.
 */

/** The lies a shot can start from. */
export const SHOT_LIES = [
  { value: "tee", label: "Tee" },
  { value: "fairway", label: "Fairway" },
  { value: "rough", label: "Rough" },
  { value: "sand", label: "Sand" },
  { value: "recovery", label: "Recovery" },
  { value: "green", label: "Green" },
] as const;

/** Draft values for one shot — strings while typed. */
export type ShotDraft = {
  club: string;
  startDistance: string;
  startLie: string;
  finishDistance: string;
  holePar: number;
  holeLength: string;
};

/** A shot the prefill can read the finish of — a saved shot or a
 *  pending one from the entry form. */
export type PrefillShot = {
  finish_distance_yards: number;
};

/** True when the shot is a putt — decided by the club alone. */
export function isPuttClub(club: string): boolean {
  return club === "Putter";
}

/** Yards → whole feet, for display (10ft stores as 3.33yd). */
export function yardsToFeet(yards: number): number {
  return Math.round(yards * 3);
}

/** Feet typed by the user → yards for the draft (10ft → 3.33yd),
 *  rounded to 2 decimals so the round-trip is clean. */
export function feetToYards(feet: number): number {
  return Math.round((feet / 3) * 100) / 100;
}

/** A shot's distance line for lists — putts read in feet ("10 ft,
 *  green → 8 ft from the pin"), every other club in yards. The
 *  stored values stay yards; only the display changes. */
export function shotDistanceText(shot: {
  club: string;
  start_distance_yards: number;
  start_lie: string;
  finish_distance_yards: number;
}): string {
  const putt = isPuttClub(shot.club);
  const start = putt
    ? `${yardsToFeet(shot.start_distance_yards)} ft`
    : `${shot.start_distance_yards} yds`;
  const finish =
    shot.finish_distance_yards <= 0
      ? "holed out"
      : putt
        ? `${yardsToFeet(shot.finish_distance_yards)} ft from the pin`
        : `${shot.finish_distance_yards} yds from the pin`;
  return `${start}, ${shot.start_lie} → ${finish}`;
}

/** Prefill for the next shot on a hole — tee shot: hole length
 *  and Driver (7 Iron on a par 3); later shots: the previous
 *  finish distance and lie, a finish within 20 yards suggesting
 *  the putter. */
export function prefillForShot(
  holeShots: PrefillShot[],
  holePar: number,
  holeLength: number | null,
): ShotDraft {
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

export function ShotFields({
  draft,
  onDraftChange,
  onParChange,
  onHoleLengthChange,
  holedOut,
  onHoledOutChange,
  idPrefix,
  required = true,
}: {
  draft: ShotDraft;
  onDraftChange: (patch: Partial<ShotDraft>) => void;
  /** Par has side effects (a new tee shot follows the par), so it
   *  gets its own handler instead of the generic one. */
  onParChange: (par: number) => void;
  /** Same for hole length (a typed length becomes the tee shot's
   *  start distance when the hole has no shots yet). */
  onHoleLengthChange: (value: string) => void;
  holedOut: boolean;
  onHoledOutChange: (v: boolean) => void;
  /** Namespaces the ids — several shot forms can sit on one page. */
  idPrefix: string;
  /** False inside the round-entry form (see the header note). */
  required?: boolean;
}) {
  // Putts read in feet; everything else in yards. The draft
  // always holds yards — convert at this display boundary only.
  const isPutt = isPuttClub(draft.club);
  const toFeetStr = (yards: string): string => {
    if (yards === "") return "";
    const n = Number(yards);
    return Number.isFinite(n) ? String(Math.round(n * 3)) : yards;
  };
  const toYardsStr = (feet: string): string => {
    if (feet === "") return "";
    const n = Number(feet);
    return Number.isFinite(n) ? String(feetToYards(n)) : feet;
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor={`${idPrefix}-hole-par`}>
            Par
          </label>
          <select
            id={`${idPrefix}-hole-par`}
            name="hole_par"
            className="input"
            value={draft.holePar}
            onChange={(e) => onParChange(Number(e.target.value))}
          >
            <option value={3}>Par 3</option>
            <option value={4}>Par 4</option>
            <option value={5}>Par 5</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`${idPrefix}-hole-length`}>
            Hole length (optional)
          </label>
          <input
            id={`${idPrefix}-hole-length`}
            name="hole_length_yards"
            type="number"
            inputMode="numeric"
            min={50}
            max={700}
            className="input"
            placeholder={`${defaultHoleLength(draft.holePar)} if blank`}
            value={draft.holeLength}
            onChange={(e) => onHoleLengthChange(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor={`${idPrefix}-shot-club`}>
            Club
          </label>
          <select
            id={`${idPrefix}-shot-club`}
            name="club"
            className="input"
            value={draft.club}
            onChange={(e) => onDraftChange({ club: e.target.value })}
          >
            {SHOT_CLUBS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`${idPrefix}-shot-start-lie`}>
            Started from
          </label>
          <select
            id={`${idPrefix}-shot-start-lie`}
            name="start_lie"
            className="input"
            value={draft.startLie}
            onChange={(e) => onDraftChange({ startLie: e.target.value })}
          >
            {SHOT_LIES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`${idPrefix}-shot-start`}>
            Start distance ({isPutt ? "ft" : "yds"})
          </label>
          <input
            id={`${idPrefix}-shot-start`}
            name="start_distance_yards"
            type="number"
            inputMode={isPutt ? "numeric" : "decimal"}
            min={0}
            max={isPutt ? 60 : 700}
            step={isPutt ? "1" : "0.5"}
            className="input"
            required={required}
            value={isPutt ? toFeetStr(draft.startDistance) : draft.startDistance}
            onChange={(e) =>
              onDraftChange({
                startDistance: isPutt ? toYardsStr(e.target.value) : e.target.value,
              })
            }
          />
        </div>
        <div>
          <label className="label" htmlFor={`${idPrefix}-shot-finish`}>
            Finish distance ({isPutt ? "ft" : "yds"})
          </label>
          <input
            id={`${idPrefix}-shot-finish`}
            name="finish_distance_yards"
            type="number"
            inputMode={isPutt ? "numeric" : "decimal"}
            min={0}
            max={isPutt ? 60 : 700}
            step={isPutt ? "1" : "0.5"}
            className="input"
            required={required}
            disabled={holedOut}
            value={holedOut ? "0" : isPutt ? toFeetStr(draft.finishDistance) : draft.finishDistance}
            onChange={(e) =>
              onDraftChange({
                finishDistance: isPutt ? toYardsStr(e.target.value) : e.target.value,
              })
            }
            placeholder={isPutt ? "Feet from the pin" : "Yards from the pin"}
          />
          {/* Disabled inputs are not submitted — carry the 0. */}
          {holedOut ? <input type="hidden" name="finish_distance_yards" value="0" /> : null}
        </div>
      </div>

      <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
        <input
          type="checkbox"
          checked={holedOut}
          onChange={(e) => onHoledOutChange(e.target.checked)}
          className="h-4 w-4 accent-masters-600"
        />
        Holed out — this shot finished the hole
      </label>
    </>
  );
}
