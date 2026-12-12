/**
 * TPP Darts scorer engine — Stage 2 (12 Dec 2026).
 *
 * Pure maths, no React/Supabase: checkout routes, dart values and
 * the DartBot visit generator. The UI lives in
 * src/app/darts/scorer/scorer-client.tsx; saving in actions.ts
 * beside it. Founder-only like the rest of the darts module.
 */

import type { DartsDart } from "@/lib/darts";

export type ScorerMode = "mate" | "bot" | "solo";

export const BOT_LEVELS = [45, 55, 65, 75, 85] as const;
export type BotLevel = (typeof BOT_LEVELS)[number];

/** A dart as thrown in the scorer. `isDouble` drives double-out
 * (BULL 50 counts, BULL 25 does not). */
export type ThrownDart = DartsDart & { isDouble: boolean };

export function singleDart(n: number): ThrownDart {
  return { label: String(n), value: n, isDouble: false };
}
export function doubleDart(n: number): ThrownDart {
  return { label: `D${n}`, value: n * 2, isDouble: true };
}
export function trebleDart(n: number): ThrownDart {
  return { label: `T${n}`, value: n * 3, isDouble: false };
}
export const MISS: ThrownDart = { label: "MISS", value: 0, isDouble: false };
export const BULL_25: ThrownDart = { label: "25", value: 25, isDouble: false };
export const BULL_50: ThrownDart = { label: "BULL", value: 50, isDouble: true };

/** Parse a route label ("T20", "D16", "20", "25", "BULL") back to a dart. */
export function dartFromLabel(label: string): ThrownDart {
  if (label === "BULL") return BULL_50;
  if (label === "25") return BULL_25;
  if (label === "MISS") return MISS;
  if (label.startsWith("T")) return trebleDart(Number(label.slice(1)));
  if (label.startsWith("D")) return doubleDart(Number(label.slice(1)));
  return singleDart(Number(label));
}

/**
 * Standard checkout routes, 2–170. Bogey numbers (169, 168, 166,
 * 165, 163, 162, 159) have no three-dart finish and are absent.
 */
export const CHECKOUT_ROUTES: Record<number, string[]> = {
  170: ["T20", "T20", "BULL"], 167: ["T20", "T19", "BULL"],
  164: ["T20", "T18", "BULL"], 161: ["T20", "T17", "BULL"],
  160: ["T20", "T20", "D20"], 158: ["T20", "T20", "D19"],
  157: ["T20", "T19", "D20"], 156: ["T20", "T20", "D18"],
  155: ["T20", "T19", "D19"], 154: ["T20", "T18", "D20"],
  153: ["T20", "T19", "D18"], 152: ["T20", "T20", "D16"],
  151: ["T20", "T17", "D20"], 150: ["T20", "T18", "D18"],
  149: ["T20", "T19", "D16"], 148: ["T20", "T16", "D20"],
  147: ["T20", "T17", "D18"], 146: ["T20", "T18", "D16"],
  145: ["T20", "T15", "D20"], 144: ["T20", "T20", "D12"],
  143: ["T20", "T17", "D16"], 142: ["T20", "T14", "D20"],
  141: ["T20", "T19", "D12"], 140: ["T20", "T20", "D10"],
  139: ["T20", "T13", "D20"], 138: ["T20", "T18", "D12"],
  137: ["T20", "T19", "D10"], 136: ["T20", "T20", "D8"],
  135: ["T20", "T17", "D12"], 134: ["T20", "T14", "D16"],
  133: ["T20", "T19", "D8"], 132: ["T20", "T16", "D12"],
  131: ["T20", "T13", "D16"], 130: ["T20", "T18", "D8"],
  129: ["T19", "T16", "D12"], 128: ["T18", "T14", "D16"],
  127: ["T20", "T17", "D8"], 126: ["T19", "T19", "D6"],
  125: ["25", "T20", "D20"], 124: ["T20", "T16", "D8"],
  123: ["T19", "T16", "D9"], 122: ["T18", "T18", "D7"],
  121: ["T20", "T11", "D14"], 120: ["T20", "20", "D20"],
  119: ["T19", "T10", "D16"], 118: ["T20", "18", "D20"],
  117: ["T20", "17", "D20"], 116: ["T20", "16", "D20"],
  115: ["T20", "15", "D20"], 114: ["T20", "14", "D20"],
  113: ["T20", "13", "D20"], 112: ["T20", "12", "D20"],
  111: ["T20", "11", "D20"], 110: ["T20", "10", "D20"],
  109: ["T20", "9", "D20"], 108: ["T20", "8", "D20"],
  107: ["T20", "7", "D20"], 106: ["T20", "6", "D20"],
  105: ["T20", "5", "D20"], 104: ["T19", "7", "D20"],
  103: ["T20", "3", "D20"], 102: ["T20", "10", "D16"],
  101: ["T17", "10", "D20"], 100: ["T20", "D20"],
  99: ["T19", "10", "D16"], 98: ["T20", "D19"], 97: ["T19", "D20"],
  96: ["T20", "D18"], 95: ["T19", "D19"], 94: ["T18", "D20"],
  93: ["T19", "D18"], 92: ["T20", "D16"], 91: ["T17", "D20"],
  90: ["T18", "D18"], 89: ["T19", "D16"], 88: ["T16", "D20"],
  87: ["T17", "D18"], 86: ["T18", "D16"], 85: ["T15", "D20"],
  84: ["T20", "D12"], 83: ["T17", "D16"], 82: ["BULL", "D16"],
  81: ["T19", "D12"], 80: ["T20", "D10"], 79: ["T13", "D20"],
  78: ["T18", "D12"], 77: ["T19", "D10"], 76: ["T20", "D8"],
  75: ["T17", "D12"], 74: ["T14", "D16"], 73: ["T19", "D8"],
  72: ["T16", "D12"], 71: ["T13", "D16"], 70: ["T10", "D20"],
  69: ["T19", "D6"], 68: ["T16", "D10"], 67: ["T17", "D8"],
  66: ["T10", "D18"], 65: ["25", "D20"], 64: ["T16", "D8"],
  63: ["T13", "D12"], 62: ["T10", "D16"], 61: ["25", "D18"],
  60: ["20", "D20"], 59: ["19", "D20"], 58: ["18", "D20"],
  57: ["17", "D20"], 56: ["16", "D20"], 55: ["15", "D20"],
  54: ["14", "D20"], 53: ["13", "D20"], 52: ["12", "D20"],
  51: ["11", "D20"], 50: ["BULL"], 49: ["9", "D20"],
  48: ["16", "D16"], 47: ["15", "D16"], 46: ["6", "D20"],
  45: ["13", "D16"], 44: ["12", "D16"], 43: ["3", "D20"],
  42: ["10", "D16"], 41: ["9", "D16"], 40: ["D20"],
  39: ["7", "D16"], 38: ["D19"], 37: ["5", "D16"], 36: ["D18"],
  35: ["3", "D16"], 34: ["D17"], 33: ["1", "D16"], 32: ["D16"],
  31: ["15", "D8"], 30: ["D15"], 29: ["13", "D8"], 28: ["D14"],
  27: ["11", "D8"], 26: ["D13"], 25: ["9", "D8"], 24: ["D12"],
  23: ["7", "D8"], 22: ["D11"], 21: ["5", "D8"], 20: ["D10"],
  19: ["3", "D8"], 18: ["D9"], 17: ["1", "D8"], 16: ["D8"],
  15: ["7", "D4"], 14: ["D7"], 13: ["5", "D4"], 12: ["D6"],
  11: ["3", "D4"], 10: ["D5"], 9: ["1", "D4"], 8: ["D4"],
  7: ["3", "D2"], 6: ["D3"], 5: ["1", "D2"], 4: ["D2"],
  3: ["1", "D1"], 2: ["D1"],
};

/** Route labels for a remaining score, or null (bogey / >170). */
export function checkoutRoute(remaining: number): string[] | null {
  return CHECKOUT_ROUTES[remaining] ?? null;
}

/** Would this dart bust from `remaining`? Below zero, exactly 1,
 * or zero without a double (bull 50 counts as a double). */
export function isBust(remaining: number, dart: ThrownDart): boolean {
  const left = remaining - dart.value;
  return left < 0 || left === 1 || (left === 0 && !dart.isDouble);
}

/* ------------------------------------------------------------------ */
/* DartBot                                                             */
/* ------------------------------------------------------------------ */

/**
 * Scoring-dart outcome templates at the two ends of the bot range;
 * levels in between interpolate. Weights are tuned so the visit
 * average lands near the level once checkout visits (which score
 * less) are mixed in — verified by simulation when built.
 */
const BOT_TEMPLATES: Record<number, [string, number][]> = {
  45: [
    ["T20", 0.06], ["T19", 0.02], ["20", 0.29], ["19", 0.07],
    ["18", 0.04], ["15", 0.04], ["12", 0.04], ["10", 0.04],
    ["25", 0.02], ["5", 0.15], ["1", 0.1], ["MISS", 0.08],
  ],
  85: [
    ["T20", 0.27], ["T19", 0.06], ["20", 0.35], ["19", 0.06],
    ["18", 0.03], ["15", 0.02], ["12", 0.02], ["10", 0.02],
    ["25", 0.02], ["5", 0.07], ["1", 0.04], ["MISS", 0.04],
  ],
};

function botScoringDart(level: BotLevel, rng: () => number): ThrownDart {
  const lo = BOT_TEMPLATES[45];
  const hi = BOT_TEMPLATES[85];
  const t = (level - 45) / 40;
  let roll = rng();
  for (let i = 0; i < lo.length; i++) {
    roll -= lo[i][1] + (hi[i][1] - lo[i][1]) * t;
    if (roll <= 0) return dartFromLabel(lo[i][0]);
  }
  return singleDart(20);
}

/** Chance the bot hits a double it's aiming at, by level. */
function botDoubleChance(level: BotLevel): number {
  return 0.1 + ((level - 45) / 40) * 0.28; // 45 -> 10%, 85 -> 38%
}

/** Chance the bot hits a treble/single setup dart on a finish. */
function botSetupChance(level: BotLevel): number {
  return 0.35 + ((level - 45) / 40) * 0.4; // 45 -> 35%, 85 -> 75%
}

/**
 * One bot dart from `remaining` with `dartsLeft` in the visit
 * (including this one). Follows checkout routes when on a finish,
 * misses doubles inside/outside like a human, sets up a finish
 * when close, and never deliberately busts.
 */
export function botDart(
  level: BotLevel,
  remaining: number,
  dartsLeft: number,
  rng: () => number = Math.random,
): ThrownDart {
  const route = checkoutRoute(remaining);
  if (route && route.length <= dartsLeft) {
    const target = dartFromLabel(route[0]);
    if (target.isDouble) {
      if (rng() < botDoubleChance(level)) return target;
      // Missed double: inside (single) or outside (miss).
      if (target.label === "BULL") return rng() < 0.6 ? BULL_25 : MISS;
      const n = Number(target.label.slice(1));
      return rng() < 0.65 ? singleDart(n) : MISS;
    }
    if (rng() < botSetupChance(level)) return target;
    // Missed setup: treble becomes the single, single drifts.
    if (target.label.startsWith("T")) {
      return singleDart(Number(target.label.slice(1)));
    }
    if (target.label === "25") return rng() < 0.5 ? BULL_50 : MISS;
    const drift = [5, 1, 20, 12, 18][Math.floor(rng() * 5)];
    const dart = singleDart(drift);
    return isBust(remaining, dart) ? MISS : dart;
  }

  // Not on a finish this visit. Score, but when close leave a
  // finish rather than a bogey or an odd one-dart double.
  for (let attempt = 0; attempt < 8; attempt++) {
    const dart = botScoringDart(level, rng);
    const left = remaining - dart.value;
    if (left < 2) continue; // would bust or leave 1
    if (left <= 170 && dartsLeft === 1 && !checkoutRoute(left)) continue;
    return dart;
  }
  return singleDart(20);
}
