/**
 * Trackman Combine CSV import — reads a TPS Shot Analysis CSV export
 * and pulls the Combine numbers out of it, so nobody has to type
 * them in by hand.
 *
 * What a TPS export actually is (established from Trackman's own
 * Help Center, SimSights, FlushLab, Tangent and Golf Fellow, 28 Nov
 * 2026 — see README):
 *   - One row per shot, 40+ columns. The columns TPP needs are
 *     Carry, Total, Side, Total Side, Club, Date/Time and Shot
 *     number. Typical header names carry their units, e.g.
 *     "Carry (yds)", "Club Speed (mph)", "Side (ft)".
 *   - Two quirks: an Excel separator line ("sep=,") sits ABOVE the
 *     header, and a units row ("mph", "yds", "deg", "rpm", ...)
 *     sits directly UNDER it. Both are skipped here.
 *   - TPS is the ONLY place a real CSV exists — the Trackman Golf
 *     app and the online portal give a shareable report link only
 *     (that link has its own import, see src/lib/trackman.ts).
 *
 * What the CSV does NOT contain — handled honestly, never guessed:
 *   - NO "Distance from Pin" column. It is worked out per shot
 *     from the target and the shot itself:
 *       fromPin = sqrt((target - carry)^2 + side^2)
 *     (Carry is the flat carry, Side the flat carry-side — the
 *     same geometry Trackman's own report uses. The average shown
 *     is the mean of the per-shot distances, not the distance of
 *     the average shot.)
 *   - NO "Target" column in a plain Shot Analysis export, so the
 *     target for each shot is INFERRED: the club says Driver, or
 *     the carry is nearest one of the Combine targets
 *     (60/70/80/90/100/110/120/140/150/160/180) within about 12
 *     yards of it (10% of the target at longer distances).
 *     If a Target column IS present it is used instead. Shots
 *     that cannot be placed are counted as unassigned and left out
 *     — and the preview says so, instead of silently forcing them
 *     into a yardage.
 *   - NO Combine SCORE. Trackman's 0–100 per-shot score is its own
 *     function of distance from pin and is NOT published as a table
 *     — the brochure only gives benchmark averages, not the formula.
 *     So scores are NEVER computed here. If the file happens to
 *     carry a per-shot Score column it is used; otherwise the
 *     total score is left at 0 and the confirm screen says so
 *     plainly ("score not in CSV — enter it from the Trackman
 *     report if you want it"). The Combine panel shows "—" for a
 *     0 total score.
 *
 * Units: read from the header ("Carry (yds)") or the units row when
 * present. Feet and metres are converted to yards. If no unit can
 * be found anywhere the parser assumes yards and says so in a
 * warning — the preview lets the user check the numbers before
 * anything is saved.
 */

export type CsvYardage = {
  /** "60".."180" — the target distance in yards. */
  yardage: string;
  /** Shots grouped to this target. */
  shots: number;
  /** Mean distance from pin, yards (mean of per-shot distances). */
  avgFromPinYds: number;
  /** Mean carry, yards. */
  avgCarryYds: number;
  /** Mean Trackman score for the target, when the file has a Score column. */
  score: number | null;
};

export type ParsedCsvCombine = {
  /** Test date from the file's Date column, YYYY-MM-DD, or null. */
  testDate: string | null;
  yardages: CsvYardage[];
  driveShots: number;
  driveDistanceYds: number | null;
  /** Mean absolute distance offline, yards. */
  driveOfflineYds: number | null;
  /** Mean Trackman score for the driver, when the file has a Score column. */
  driveScore: number | null;
  /** Total Combine score — only when the file has a Score column. */
  totalScore: number | null;
  shotsRead: number;
  shotsUnassigned: number;
  /** Distance unit the file was read in ("yds" | "m" | "ft"). */
  distanceUnit: string;
  /** Columns the parser recognised, for the preview. */
  columnsFound: string[];
  /** Plain-English caveats shown on the preview, before saving. */
  warnings: string[];
};

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Combine target yardages a shot can be grouped to. 110 and 150
 * are the old-format targets (2010 Combine); the current test uses
 * 60/70/80/90/100/120/140/160/180 + Driver. */
const TARGETS = [60, 70, 80, 90, 100, 110, 120, 140, 150, 160, 180];
/** A shot must sit within ~12 yards of its target (10% of the
 * target at longer distances) to be grouped to it — a shot further
 * off was either a duff or aimed elsewhere, so it is unassigned
 * rather than forced into a yardage. */
const nearestToleranceYds = (target: number) => Math.max(12, target * 0.1);
const DRIVER_CARRY_YDS = 205;

/* ------------------------------------------------------------------ */
/* Minimal CSV reader: quoted fields, embedded commas, CRLF.          */
/* ------------------------------------------------------------------ */

export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const pushField = () => {
    row.push(field);
    field = "";
  };
  const pushRow = () => {
    pushField();
    // Drop wholly-blank rows (trailing newline, blank lines).
    if (row.some((c) => c.trim() !== "")) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      pushField();
    } else if (ch === "\r") {
      // CRLF: swallow the \n that follows.
      if (text[i + 1] === "\n") i++;
      pushRow();
    } else if (ch === "\n") {
      pushRow();
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length) pushRow();
  return rows;
}

/** "Carry (yds)" -> { name: "carry", unit: "yds" }. */
export function splitHeader(cell: string): { name: string; unit: string | null } {
  const m = cell.trim().match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  const raw = (m ? m[1] : cell).trim().toLowerCase();
  const name = raw.replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
  const unit = m ? m[2].trim().toLowerCase() : null;
  return { name, unit };
}

const UNIT_TOKENS = new Set([
  "mph", "kmh", "m s", "ms", "yds", "yd", "m", "ft", "deg", "rpm",
  "s", "sec", "mm", "cm", "%", "in",
]);

export function isUnitsRow(row: string[]): boolean {
  const cells = row.map((c) => c.trim().toLowerCase()).filter(Boolean);
  if (!cells.length) return false;
  const hits = cells.filter((c) => UNIT_TOKENS.has(c)).length;
  return hits / cells.length >= 0.5;
}

/** "12.3 L", "12.3R", "L 12.3", "-4.5" -> signed number or null. */
export function parseSide(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const m = t.match(/^(?:([LR])\s*)?(-?\d+(?:\.\d+)?)\s*([LR])?$/i);
  if (!m) return null;
  const v = Number(m[2]);
  if (!Number.isFinite(v)) return null;
  const dir = (m[1] ?? m[3] ?? "").toUpperCase();
  return dir === "L" ? -Math.abs(v) : v;
}

export function parseNum(raw: string): number | null {
  const v = Number(raw.trim().replace(/,/g, ""));
  return Number.isFinite(v) ? v : null;
}

function toYards(value: number, unit: string | null): number {
  if (unit === "ft") return value / 3;
  if (unit === "m") return value * 1.09361;
  return value; // "yds" / "yd" / unknown-but-assumed-yards
}

/** Date from a TPS Date cell. Tries ISO first, then UK day-first
 * (the user is UK-based), then US month-first as a last resort.
 * Returns YYYY-MM-DD or null. */
function parseDateCell(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (dmy) {
    let [, a, b, y] = dmy;
    if (y.length === 2) y = `20${y}`;
    const first = Number(a);
    const second = Number(b);
    // Day-first when the first number cannot be a month.
    const day = first > 12 ? first : second > 12 ? second : first;
    const month = day === first ? second : first;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Column matching — header names vary by TPS version / units, so     */
/* match on the normalised name, with aliases.                       */
/* ------------------------------------------------------------------ */

type ColMap = {
  carry: number;
  total: number;
  side: number;
  totalSide: number;
  club: number;
  date: number;
  target: number;
  score: number;
};

const ALIASES: Array<{ keys: string[]; field: keyof ColMap }> = [
  { keys: ["carry", "carry distance"], field: "carry" },
  { keys: ["total", "total distance"], field: "total" },
  { keys: ["carry side", "side"], field: "side" },
  { keys: ["total side", "side total"], field: "totalSide" },
  { keys: ["club", "club type"], field: "club" },
  { keys: ["date", "date time", "time"], field: "date" },
  { keys: ["target", "target distance", "target yardage"], field: "target" },
  { keys: ["score"], field: "score" },
];

function matchColumns(header: Array<{ name: string; unit: string | null }>): ColMap {
  const map: ColMap = { carry: -1, total: -1, side: -1, totalSide: -1, club: -1, date: -1, target: -1, score: -1 };
  header.forEach((h, i) => {
    for (const a of ALIASES) {
      if (map[a.field] === -1 && a.keys.includes(h.name)) map[a.field] = i;
    }
  });
  return map;
}

function columnLabel(field: keyof ColMap): string {
  return {
    carry: "Carry",
    total: "Total",
    side: "Side",
    totalSide: "Total Side",
    club: "Club",
    date: "Date",
    target: "Target",
    score: "Score",
  }[field];
}

/* ------------------------------------------------------------------ */
/* Main parse                                                          */
/* ------------------------------------------------------------------ */

/**
 * Parse TPS Shot Analysis CSV text into Combine numbers. Never
 * throws on a bad file — returns { error } in plain English.
 * Caps at 5,000 data rows so a huge session export cannot hang the
 * server action.
 */
export function parseTrackmanCsv(
  text: string,
): ParsedCsvCombine | { error: string } {
  if (!text || !text.trim()) return { error: "That file looks empty." };
  const rows = parseCsvRows(text.replace(/^\uFEFF/, ""));
  if (!rows.length) return { error: "That file looks empty." };

  // Skip the Excel "sep=," line, then find the header row: the first
  // row that mentions Carry. Anything before it is preamble.
  let headerIdx = -1;
  for (let i = 0; i < rows.length; i++) {
    const joined = rows[i].join(" ").toLowerCase();
    if (/sep\s*=/.test(joined) && rows[i].length <= 2) continue;
    if (joined.includes("carry")) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) {
    return {
      error:
        "Could not find a Carry column in that file. It needs to be a Trackman Performance Studio Shot Analysis export — TPS > Shot Analysis > Table View > Export > TrackMan CSV. The Trackman Golf app and the online portal do not export CSVs.",
    };
  }
  const header = rows[headerIdx].map(splitHeader);
  const cols = matchColumns(header);
  if (cols.carry === -1) {
    return { error: "Could not find a Carry column in that file. Check it is a TPS Shot Analysis CSV export." };
  }

  // Units row directly under the header (e.g. "mph | yds | deg").
  let dataStart = headerIdx + 1;
  if (dataStart < rows.length && isUnitsRow(rows[dataStart])) dataStart++;

  const distanceUnit =
    header[cols.carry]?.unit && ["yds", "yd", "m", "ft"].includes(header[cols.carry].unit as string)
      ? (header[cols.carry].unit as string)
      : (rows[headerIdx + 1]?.[cols.carry]?.trim().toLowerCase() ?? null);
  const unitKnown = ["yds", "yd", "m", "ft"].includes(distanceUnit ?? "");
  const unit = unitKnown ? (distanceUnit as string) : "yds";
  const sideUnit = header[cols.side]?.unit ?? null;
  const totalUnit = header[cols.total]?.unit ?? null;
  const totalSideUnit = header[cols.totalSide]?.unit ?? null;

  const warnings: string[] = [];
  if (!unitKnown) {
    warnings.push(
      "Could not tell which units this file is in — distances are assumed to be yards. Check the preview numbers before saving.",
    );
  }
  if (cols.side === -1) {
    warnings.push(
      "No Side column in this file, so distance from pin is worked out from carry alone (how long/short of the target each shot finished). Add the Side column in TPS for the full picture.",
    );
  }
  if (cols.target === -1) {
    warnings.push(
      "No Target column in this file, so each shot is grouped to the Combine target nearest its carry. Check the shot counts below — a shot that does not sit near any target is left out and counted as unassigned.",
    );
  }
  if (cols.score === -1) {
    warnings.push(
      "No Score column in this file — the Combine score is Trackman's own scoring and is not in a TPS export. The total score is left at 0; enter it from the Trackman report on the confirm screen if you want it.",
    );
  }
  if (cols.date === -1) {
    warnings.push("No Date column in this file — pick the test date on the confirm screen.");
  }
  if (cols.club === -1) {
    warnings.push("No Club column in this file — driver shots are spotted by carry distance instead (over 205 yards).");
  }

  type Group = { shots: number; fromPin: number[]; carry: number[]; scores: number[] };
  const groups = new Map<string, Group>();
  const drive = { shots: 0, carry: [] as number[], totals: [] as number[], offsides: [] as number[], scores: [] as number[] };
  const dates = new Map<string, number>();
  let shotsRead = 0;
  let shotsUnassigned = 0;

  const dataRows = rows.slice(dataStart, dataStart + 5000);
  for (const r of dataRows) {
    const carryRaw = cols.carry >= 0 ? (r[cols.carry] ?? "") : "";
    const carry = parseNum(carryRaw);
    if (carry == null) continue; // blank / summary row
    shotsRead++;

    const carryYds = toYards(carry, unit);
    const sideYds =
      cols.side >= 0
        ? (() => {
            const s = parseSide(r[cols.side] ?? "");
            return s == null ? 0 : toYards(Math.abs(s), sideUnit ?? unit);
          })()
        : 0;
    const score = cols.score >= 0 ? parseNum(r[cols.score] ?? "") : null;
    const club = cols.club >= 0 ? (r[cols.club] ?? "").trim().toLowerCase() : "";
    const dateCell = cols.date >= 0 ? parseDateCell(r[cols.date] ?? "") : null;
    if (dateCell) dates.set(dateCell, (dates.get(dateCell) ?? 0) + 1);

    // Driver first: the club says so, or the carry is beyond any target.
    if (club.includes("driver") || carryYds >= DRIVER_CARRY_YDS) {
      drive.shots++;
      drive.carry.push(carryYds);
      const totalRaw = cols.total >= 0 ? parseNum(r[cols.total] ?? "") : null;
      if (totalRaw != null) drive.totals.push(toYards(totalRaw, totalUnit ?? unit));
      const tSideRaw = cols.totalSide >= 0 ? parseSide(r[cols.totalSide] ?? "") : null;
      if (tSideRaw != null) drive.offsides.push(toYards(Math.abs(tSideRaw), totalSideUnit ?? unit));
      else if (cols.side >= 0) drive.offsides.push(sideYds);
      if (score != null) drive.scores.push(score);
      continue;
    }

    // Target: explicit column wins; otherwise nearest Combine target.
    let target: number | null = null;
    if (cols.target >= 0) {
      const tRaw = (r[cols.target] ?? "").trim().toLowerCase();
      if (tRaw.includes("driver")) {
        drive.shots++;
        drive.carry.push(carryYds);
        const totalRaw = cols.total >= 0 ? parseNum(r[cols.total] ?? "") : null;
        if (totalRaw != null) drive.totals.push(toYards(totalRaw, totalUnit ?? unit));
        const tSideRaw = cols.totalSide >= 0 ? parseSide(r[cols.totalSide] ?? "") : null;
        if (tSideRaw != null) drive.offsides.push(toYards(Math.abs(tSideRaw), totalSideUnit ?? unit));
        if (score != null) drive.scores.push(score);
        continue;
      }
      const tNum = parseNum(tRaw.replace(/[^0-9.]/g, ""));
      if (tNum != null && TARGETS.includes(Math.round(tNum))) target = Math.round(tNum);
    }
    if (target == null) {
      let best: number | null = null;
      let bestGap = Infinity;
      for (const t of TARGETS) {
        const gap = Math.abs(carryYds - t);
        if (gap < bestGap) {
          bestGap = gap;
          best = t;
        }
      }
      if (best != null && bestGap <= nearestToleranceYds(best)) target = best;
    }
    if (target == null) {
      shotsUnassigned++;
      continue;
    }

    const key = String(target);
    const g = groups.get(key) ?? { shots: 0, fromPin: [], carry: [], scores: [] };
    g.shots++;
    g.fromPin.push(Math.sqrt((target - carryYds) ** 2 + sideYds ** 2));
    g.carry.push(carryYds);
    if (score != null) g.scores.push(score);
    groups.set(key, g);
  }

  if (!shotsRead) return { error: "No shots found in that file — check it is a TPS Shot Analysis CSV with shot rows in it." };
  if (!groups.size && !drive.shots) {
    return {
      error:
        "No shots could be grouped to a Combine target. The file's carries do not sit near 60–180 yards, so it may not be a Combine session — or the distances may be in metres and were read as yards. Check the file and try again.",
    };
  }
  if (shotsUnassigned > 0) {
    warnings.push(
      `${shotsUnassigned} shot${shotsUnassigned === 1 ? "" : "s"} could not be placed near any Combine target and ${shotsUnassigned === 1 ? "was" : "were"} left out — check the file if you expected them in the test.`,
    );
  }

  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const yardages: CsvYardage[] = [...groups.entries()]
    .map(([yardage, g]) => ({
      yardage,
      shots: g.shots,
      avgFromPinYds: round1(avg(g.fromPin) ?? 0),
      avgCarryYds: round1(avg(g.carry) ?? 0),
      score: g.scores.length ? round1(avg(g.scores) ?? 0) : null,
    }))
    .sort((a, b) => Number(a.yardage) - Number(b.yardage));

  const driveDistanceYds = drive.totals.length
    ? round1(avg(drive.totals) ?? 0)
    : drive.carry.length
      ? round1(avg(drive.carry) ?? 0)
      : null;
  const driveOfflineYds = drive.offsides.length ? round1(avg(drive.offsides) ?? 0) : null;
  const driveScore = drive.scores.length ? round1(avg(drive.scores) ?? 0) : null;

  // Total score only when the file carries per-shot scores: the mean
  // of the per-target scores (driver included), as Trackman reports it.
  let totalScore: number | null = null;
  const scored = [...yardages.map((y) => y.score), driveScore].filter(
    (s): s is number => s != null,
  );
  if (scored.length && yardages.every((y) => y.score != null)) {
    totalScore = round1(scored.reduce((a, b) => a + b, 0) / scored.length);
  }

  let testDate: string | null = null;
  let bestCount = 0;
  for (const [d, c] of dates) {
    if (c > bestCount) {
      bestCount = c;
      testDate = d;
    }
  }

  const columnsFound = (Object.keys(cols) as Array<keyof ColMap>)
    .filter((k) => cols[k] >= 0)
    .map(columnLabel);

  return {
    testDate,
    yardages,
    driveShots: drive.shots,
    driveDistanceYds,
    driveOfflineYds,
    driveScore,
    totalScore,
    shotsRead,
    shotsUnassigned,
    distanceUnit: unit,
    columnsFound,
    warnings,
  };
}

/** The scores_json TPP stores: distance from pin (yards) by
 * yardage — the same shape the link import and hand entry use. */
export function scoresJsonFromCsv(p: ParsedCsvCombine): Record<string, number> {
  const out: Record<string, number> = {};
  for (const y of p.yardages) out[y.yardage] = y.avgFromPinYds;
  return out;
}
