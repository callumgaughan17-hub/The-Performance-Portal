/**
 * Practice-session import — paste a Trackman report link, or upload
 * a launch-monitor CSV (FlightScope, SkyTrak, Foresight, Trackman TPS).
 *
 * ROUTE A — Trackman link (verified server-side, 4 Dec 2026):
 *   The shared report page is a JavaScript app — its HTML is only
 *   a 2.5 KB shell with no shot data in it. But the app itself
 *   POSTs to Trackman's report feed, which needs NO login, cookie
 *   or API key, and the same call works server-side:
 *     POST https://golf-player-activities.trackmangolf.com/api/reports/getactivityreport
 *     { ActivityId, Altitude?, Temperature?, BallType? }
 *   A practice report answers HTTP 200 with Kind "multiGroupReport"
 *   and one StrokeGroup per club, each with the full per-shot
 *   Measurement objects. (A Combine report uses the sibling
 *   /getreport endpoint instead — see src/lib/trackman.ts — and is
 *   refused here with a plain message pointing at the Combine
 *   import.) Verified against the user's real link
 *   https://tm-short.me/pbkIlXd (Driver, 26 Jul 2026, 30 shots):
 *   the API's first shot reads BallSpeed 73.034 m/s, Carry 258.26 m,
 *   CarrySide −2.59 m — the report page shows 73.0 / 258.3 / 2.6L,
 *   and the API's averages (carry 259.4 m, ball 73.3 m/s) match the
 *   page's Average row exactly.
 *   The link's `a=` parameter is the activity id. A tm-short.me
 *   link is resolved server-side (fetch follows the redirect) and
 *   the final URL is read for it.
 *
 * ROUTE B — CSV (verified against the real FlightScope fixture,
 *   ~/workspace/user/files/full_swing_-_01_12_2026_12_45_22.csv):
 *   68 numbered shots + Avg/Dev summary rows, all 7 Iron, indoor,
 *   date 1 Dec 2026 — the date is in the FILENAME only, not the
 *   file. Columns carry units in the header ("Ball (mph)",
 *   "Carry (yds)"); direction values are L/R labels with a
 *   NON-BREAKING SPACE ("11.7 R"). Recomputed carry mean 176.3
 *   and ball mean 122.9 match the file's Avg row exactly.
 *
 * UNITS: everything is normalised to yards / mph in storage
 * (matching the Combine display). Trackman's JSON is METRIC
 * (metres, m/s) even when the report says yards. The FlightScope
 * CSV is imperial. The source units are recorded on the session.
 *
 * OFFLINE CONVENTION (one rule, everywhere): signed, LEFT is
 * negative, RIGHT is positive. Trackman's CarrySide is already
 * signed that way (negative = left). CSV labels ("11.7 R", "0.2 L")
 * are converted the same way. Distance from pin is then
 *   fromPin = sqrt((target − carry)^2 + offline^2)
 * with the sign dropped only inside that square.
 *
 * SCORING: a shot is scored Combine-style (see
 * combineShotSG in src/lib/strokes-gained.ts) ONLY when a target
 * distance is known for its club — set by the user on the preview,
 * since neither the Trackman practice report nor the CSVs carry
 * one. No target means no SG: the shot is stored with its raw
 * numbers and the session shows averages / consistency /
 * dispersion only. SG is never invented for a targetless shot.
 *
 * Privacy: the Trackman feed returns the player's name (used on
 * the confirm screen only, like the Combine import). Nothing else
 * from the feed is stored.
 */

import { combineShotSG } from "@/lib/strokes-gained";
import { isUnitsRow, parseCsvRows, parseNum, parseSide, splitHeader } from "@/lib/trackmanCsv";

export type PracticeSource = "trackman" | "flightscope" | "skytrak" | "foresight" | "other";

/** One imported shot, normalised to yards / mph. */
export type ImportShot = {
  shotNumber: number;
  club: string;
  ballSpeedMph: number | null;
  clubSpeedMph: number | null;
  smash: number | null;
  carryYds: number | null;
  totalYds: number | null;
  /** Signed offline, yards: LEFT negative, RIGHT positive. */
  offlineYds: number | null;
  spinRpm: number | null;
  launchAngle: number | null;
  attackAngle: number | null;
  clubPath: number | null;
  faceAngle: number | null;
  faceToPath: number | null;
  dynamicLoft: number | null;
  /** Any other numeric metrics, kept as-is (key = normalised header). */
  extra: Record<string, number | null>;
};

/** What the preview step returns: the session, its shots, and any
 * plain-English caveats — nothing is saved until the user confirms. */
export type ImportPreview = {
  source: PracticeSource;
  /** Trackman only: the shared link as pasted. */
  sourceUrl: string | null;
  /** CSV only: the uploaded filename. */
  sourceFilename: string | null;
  /** Session date YYYY-MM-DD, or null when it could not be found. */
  sessionDate: string | null;
  /** Player name from the report, for the confirm screen only. */
  playerName: string;
  clubs: string[];
  shotCount: number;
  shots: ImportShot[];
  warnings: string[];
  /** "metric" | "imperial" — what the source was read in. */
  unitsSource: "metric" | "imperial";
  columnsFound: string[];
};

const M_TO_YDS = 1.09361;
const MS_TO_MPH = 2.23694;
const KMH_TO_MPH = 0.621371;
const round1 = (v: number) => Math.round(v * 10) / 10;
const mToYds = (m: number) => round1(m * M_TO_YDS);
const msToMph = (v: number) => round1(v * MS_TO_MPH);

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function avg(nums: number[]): number | null {
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/* ------------------------------------------------------------------ */
/* Route A — Trackman practice report link                             */
/* ------------------------------------------------------------------ */

const ACTIVITY_API =
  "https://golf-player-activities.trackmangolf.com/api/reports/getactivityreport";

export type TrackmanPracticeLink = {
  activityId: string;
  altitude: number | null;
  temperature: number | null;
  ballType: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Pull the activity id out of a pasted Trackman practice link.
 * Accepts a tm-short.me link (resolved server-side first), the
 * full web-dynamic-reports URL, or a bare activity UUID. */
export async function parseTrackmanPracticeLink(
  raw: string,
): Promise<TrackmanPracticeLink | { error: string }> {
  const text = (raw ?? "").trim();
  if (!text) return { error: "Paste the Trackman report link first." };
  if (UUID.test(text)) {
    return { activityId: text.toLowerCase(), altitude: null, temperature: null, ballType: null };
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return {
      error:
        "That does not look like a Trackman report link. Copy the link from myTrackman / Trackman Golf and paste the whole thing.",
    };
  }
  // Short link: follow it server-side and read the real report URL.
  if (url.hostname === "tm-short.me") {
    let res: Response;
    try {
      res = await fetch(text, { redirect: "follow", signal: AbortSignal.timeout(15000) });
    } catch {
      return { error: "Could not open that short link. Check the link and try again." };
    }
    if (!res.ok) {
      return { error: `That short link did not open (HTTP ${res.status}). Check the link and try again.` };
    }
    try {
      url = new URL(res.url);
    } catch {
      return { error: "That short link did not lead to a Trackman report. Check the link and try again." };
    }
  }
  if (url.hostname !== "web-dynamic-reports.trackmangolf.com") {
    return {
      error:
        "That link is not a Trackman dynamic report link — it should start with web-dynamic-reports.trackmangolf.com (or a tm-short.me link to one).",
    };
  }
  const activityId = url.searchParams.get("a") ?? url.searchParams.get("ActivityId") ?? "";
  if (!UUID.test(activityId)) {
    return {
      error:
        "Could not find a session id in that link. Make sure you pasted the full shared report link, not a page from inside the Trackman app.",
    };
  }
  const alt = url.searchParams.get("nd_altitude");
  const temp = url.searchParams.get("nd_temperature");
  return {
    activityId: activityId.toLowerCase(),
    altitude: alt != null && alt !== "" && Number.isFinite(Number(alt)) ? Number(alt) : null,
    temperature: temp != null && temp !== "" && Number.isFinite(Number(temp)) ? Number(temp) : null,
    ballType: url.searchParams.get("nd_ballType") || null,
  };
}

/** Fetch the raw activity report JSON from Trackman's report feed.
 * Throws a plain-English error when the report cannot be read. */
export async function fetchTrackmanActivityReport(
  link: TrackmanPracticeLink,
): Promise<unknown> {
  const body: Record<string, unknown> = { ActivityId: link.activityId };
  if (link.altitude != null) body.Altitude = link.altitude;
  if (link.temperature != null) body.Temperature = link.temperature;
  if (link.ballType) body.BallType = link.ballType;
  let res: Response;
  try {
    res = await fetch(ACTIVITY_API, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error("Could not reach Trackman to read that report. Check your connection and try again.");
  }
  if (res.status === 404 || res.status === 400) {
    throw new Error(
      "Trackman could not find a practice session with that id. Check the link is the full shared report link and try again.",
    );
  }
  if (!res.ok) {
    throw new Error(`Trackman did not return that report (HTTP ${res.status}). Try again in a moment.`);
  }
  try {
    return await res.json();
  } catch {
    throw new Error("Trackman returned something unexpected for that report. Try again in a moment.");
  }
}

/**
 * Turn the raw activity-report JSON into the shots TPP stores.
 * Returns an error string instead of throwing when the report is
 * not a practice session.
 *
 * Mapping (checked against the live report page, 4 Dec 2026):
 *   - Kind must be "multiGroupReport" (a practice session). A
 *     Combine report (Kind "combineTestReport") is refused — it
 *     belongs in the Combine import, not here.
 *   - one StrokeGroup per club; group Club is the club name,
 *     group Date is the session date, Player.Name the player.
 *   - per shot, Measurement (all METRIC): BallSpeed / ClubSpeed
 *     (m/s -> mph), Carry / Total / CarrySide (m -> yards,
 *     CarrySide already signed: negative = left), SpinRate,
 *     LaunchAngle, AttackAngle, ClubPath, FaceAngle, FaceToPath,
 *     DynamicLoft, SmashFactor.
 */
export function parseActivityReport(
  raw: unknown,
  sourceUrl: string,
): ImportPreview | { error: string } {
  if (!isRecord(raw)) return { error: "Trackman returned something unexpected for that report." };
  if (raw.Kind === "combineTestReport") {
    return {
      error:
        "That link is a Trackman Combine report, not a practice session — import it from the Combine page instead (Test Area → Import from Trackman).",
    };
  }
  if (raw.Kind !== "multiGroupReport") {
    return {
      error:
        "That link is not a Trackman practice report — it looks like a different kind of Trackman report. Open a practice session in Trackman and share that link.",
    };
  }
  const groups = Array.isArray(raw.StrokeGroups) ? raw.StrokeGroups : [];
  if (!groups.length) return { error: "That practice report has no shot groups in it." };

  const shots: ImportShot[] = [];
  const clubs: string[] = [];
  const dates = new Map<string, number>();
  let playerName = "Unknown player";
  const timeRaw = typeof raw.Time === "string" ? raw.Time : "";
  if (/^\d{4}-\d{2}-\d{2}/.test(timeRaw)) {
    dates.set(timeRaw.slice(0, 10), 1000);
  }

  for (const g of groups) {
    if (!isRecord(g)) continue;
    const club = typeof g.Club === "string" && g.Club ? g.Club : "Unknown club";
    if (!clubs.includes(club)) clubs.push(club);
    const strokes = Array.isArray(g.Strokes) ? g.Strokes : [];
    const groupDate = typeof g.Date === "string" ? g.Date.slice(0, 10) : "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(groupDate)) {
      dates.set(groupDate, (dates.get(groupDate) ?? 0) + strokes.length);
    }
    const player = isRecord(g.Player) ? g.Player : {};
    if (typeof player.Name === "string" && player.Name) playerName = player.Name;
    for (const s of strokes) {
      if (!isRecord(s) || !isRecord(s.Measurement)) continue;
      const m = s.Measurement as Record<string, unknown>;
      const carryM = num(m.Carry);
      const ballMs = num(m.BallSpeed);
      const clubMs = num(m.ClubSpeed);
      const sideM = num(m.CarrySide);
      const totalM = num(m.Total);
      shots.push({
        shotNumber: shots.length + 1,
        club,
        ballSpeedMph: ballMs != null ? msToMph(ballMs) : null,
        clubSpeedMph: clubMs != null ? msToMph(clubMs) : null,
        smash: num(m.SmashFactor) != null ? round1(num(m.SmashFactor) as number) : null,
        carryYds: carryM != null ? mToYds(carryM) : null,
        totalYds: totalM != null ? mToYds(totalM) : null,
        offlineYds: sideM != null ? mToYds(sideM) : null,
        spinRpm: num(m.SpinRate) != null ? Math.round(num(m.SpinRate) as number) : null,
        launchAngle: num(m.LaunchAngle),
        attackAngle: num(m.AttackAngle),
        clubPath: num(m.ClubPath),
        faceAngle: num(m.FaceAngle),
        faceToPath: num(m.FaceToPath),
        dynamicLoft: num(m.DynamicLoft),
        extra: {
          totalSideYds: num(m.TotalSide) != null ? mToYds(num(m.TotalSide) as number) : null,
          spinLoft: num(m.SpinLoft),
          spinAxis: num(m.SpinAxis),
          maxHeightYds: num(m.MaxHeight) != null ? mToYds(num(m.MaxHeight) as number) : null,
          hangTime: num(m.HangTime),
          landingAngle: num(m.LandingAngle),
        },
      });
    }
  }

  if (!shots.length) return { error: "That practice report has no shots in it." };
  if (!shots.some((s) => s.carryYds != null)) {
    return { error: "That practice report has no carry distances in it — nothing to import." };
  }

  let sessionDate: string | null = null;
  let bestCount = 0;
  for (const [d, c] of dates) {
    if (c > bestCount) {
      bestCount = c;
      sessionDate = d;
    }
  }

  return {
    source: "trackman",
    sourceUrl,
    sourceFilename: null,
    sessionDate,
    playerName,
    clubs,
    shotCount: shots.length,
    shots,
    warnings: [
      "Distances in this report are normalised to 25°C at sea level, as Trackman reports them — they are the report's numbers, not raw range distances.",
    ],
    unitsSource: "metric",
    columnsFound: ["Club Speed", "Attack Angle", "Ball Speed", "Spin Rate", "Carry", "Side"],
  };
}

/* ------------------------------------------------------------------ */
/* Route B — launch-monitor CSV                                        */
/* ------------------------------------------------------------------ */

type CsvColMap = {
  shot: number;
  club: number;
  ballSpeed: number;
  clubSpeed: number;
  smash: number;
  carry: number;
  total: number;
  side: number;
  totalSide: number;
  spin: number;
  launch: number;
  attackAngle: number;
  clubPath: number;
  faceAngle: number;
  faceToPath: number;
  dynamicLoft: number;
  date: number;
};

const CSV_ALIASES: Array<{ keys: string[]; field: keyof CsvColMap }> = [
  { keys: ["shot", "shot number", "shot no", "no"], field: "shot" },
  { keys: ["club", "club name", "club type"], field: "club" },
  { keys: ["ball", "ball speed"], field: "ballSpeed" },
  { keys: ["club speed"], field: "clubSpeed" },
  { keys: ["smash", "smash factor"], field: "smash" },
  { keys: ["carry", "carry distance"], field: "carry" },
  { keys: ["total", "total distance"], field: "total" },
  { keys: ["carry side", "side", "lateral", "offline", "side carry"], field: "side" },
  { keys: ["total side", "side total"], field: "totalSide" },
  { keys: ["spin", "spin rate", "backspin", "back spin"], field: "spin" },
  { keys: ["launch", "launch angle", "launch v", "launch vertical"], field: "launch" },
  { keys: ["aoa", "attack angle"], field: "attackAngle" },
  { keys: ["club path"], field: "clubPath" },
  { keys: ["face angle"], field: "faceAngle" },
  { keys: ["face to path", "ftp"], field: "faceToPath" },
  { keys: ["dynamic loft"], field: "dynamicLoft" },
  { keys: ["date", "date time", "time"], field: "date" },
];

function matchCsvColumns(header: Array<{ name: string; unit: string | null }>): CsvColMap {
  const map: CsvColMap = {
    shot: -1, club: -1, ballSpeed: -1, clubSpeed: -1, smash: -1, carry: -1,
    total: -1, side: -1, totalSide: -1, spin: -1, launch: -1, attackAngle: -1,
    clubPath: -1, faceAngle: -1, faceToPath: -1, dynamicLoft: -1, date: -1,
  };
  header.forEach((h, i) => {
    for (const a of CSV_ALIASES) {
      if (map[a.field] === -1 && a.keys.includes(h.name)) map[a.field] = i;
    }
  });
  return map;
}

function speedToMph(value: number, unit: string | null): number {
  const u = (unit ?? "").toLowerCase().replace(/\s+/g, "");
  if (u === "m/s" || u === "ms" || u === "mps") return value * MS_TO_MPH;
  if (u === "km/h" || u === "kmh" || u === "kph") return value * KMH_TO_MPH;
  return value; // mph, or unknown-but-assumed-mph
}

function distToYards(value: number, unit: string | null): number {
  const u = (unit ?? "").toLowerCase();
  if (u === "m" || u === "meter" || u === "meters" || u === "metre" || u === "metres") return value * M_TO_YDS;
  if (u === "ft" || u === "feet" || u === "foot") return value / 3;
  return value; // yds / yd, or unknown-but-assumed-yards
}

function isMetricDistance(unit: string | null): boolean {
  const u = (unit ?? "").toLowerCase();
  return u === "m" || u === "meter" || u === "meters" || u === "metre" || u === "metres";
}

function isMetricSpeed(unit: string | null): boolean {
  const u = (unit ?? "").toLowerCase().replace(/\s+/g, "");
  return u === "m/s" || u === "ms" || u === "mps" || u === "km/h" || u === "kmh" || u === "kph";
}

/** Date from a CSV Date cell (ISO first, then UK day-first, then
 * US month-first) — same rule as the TPS Combine parser. */
function parseCsvDateCell(raw: string): string | null {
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
    const day = first > 12 ? first : second > 12 ? second : first;
    const month = day === first ? second : first;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return null;
}

/** Date from a filename: DD_MM_YYYY or YYYY-MM-DD anywhere in it
 * (the FlightScope export names files like
 * full_swing_-_01_12_2026_12_45_22.csv — the date is in the name
 * only, never in the file). */
export function dateFromFilename(filename: string): string | null {
  const iso = filename.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = filename.match(/(\d{1,2})[_.-](\d{1,2})[_.-](\d{4})/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return `${dmy[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return null;
}

function guessSource(headerNames: string[], filename: string): PracticeSource {
  const joined = `${headerNames.join(" ")} ${filename}`.toLowerCase();
  if (joined.includes("flightscope") || joined.includes("mevo")) return "flightscope";
  if (joined.includes("skytrak")) return "skytrak";
  if (joined.includes("foresight") || joined.includes("fsx") || joined.includes("gcquad") || joined.includes("gc3")) return "foresight";
  if (joined.includes("trackman") || joined.includes("tps")) return "trackman";
  return "other";
}

/**
 * Parse a launch-monitor practice CSV into the shots TPP stores.
 * Never throws on a bad file — returns { error } in plain English.
 * Caps at 5,000 data rows so a huge session export cannot hang
 * the server action.
 *
 * Rules (verified against the real FlightScope fixture):
 *   - header is the first row mentioning Carry or Ball Speed;
 *     an Excel "sep=," line and a units row are skipped.
 *   - a row is a shot only when its Shot number parses as a
 *     number — the Avg/Dev summary rows at the foot of a
 *     FlightScope export are skipped, not imported as shots.
 *   - direction labels ("11.7 R", "0.2 L" — note the non-breaking
 *     space) parse to signed offline: L negative, R positive.
 *   - "-" placeholders and missing values are tolerated (null).
 *   - units come from the header ("(mph)", "(yds)", "(m)") or the
 *     units row; unknown units are assumed yards/mph and flagged
 *     in a warning — the preview lets the user check the numbers
 *     before anything is saved.
 *   - the session date comes from a Date column when there is one,
 *     else the filename, else null (the form asks for it).
 *   - a file may carry more than one club — shots keep their own
 *     club and the preview groups by it.
 */
export function parsePracticeCsv(
  text: string,
  filename: string,
): ImportPreview | { error: string } {
  if (!text || !text.trim()) return { error: "That file looks empty." };
  const rows = parseCsvRows(text.replace(/^\uFEFF/, ""));
  if (!rows.length) return { error: "That file looks empty." };

  let headerIdx = -1;
  for (let i = 0; i < rows.length; i++) {
    const joined = rows[i].join(" ").toLowerCase();
    if (/sep\s*=/.test(joined) && rows[i].length <= 2) continue;
    if (joined.includes("carry") || joined.includes("ball")) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) {
    return {
      error:
        "Could not find a Carry or Ball Speed column in that file. It needs to be a launch-monitor session export — FlightScope (myflightscope.com → Export to CSV), SkyTrak (Driving Range → History → Export → CSV) or Foresight FSX (Export → CSV).",
    };
  }
  const header = rows[headerIdx].map(splitHeader);
  const cols = matchCsvColumns(header);
  if (cols.carry === -1 && cols.ballSpeed === -1) {
    return { error: "Could not find a Carry or Ball Speed column in that file. Check it is a launch-monitor session export." };
  }

  let dataStart = headerIdx + 1;
  if (dataStart < rows.length && isUnitsRow(rows[dataStart])) dataStart++;

  const carryUnit = header[cols.carry]?.unit ?? null;
  const sideUnit = header[cols.side]?.unit ?? carryUnit;
  const speedUnit = header[cols.ballSpeed]?.unit ?? header[cols.clubSpeed]?.unit ?? null;
  const unitsSource: "metric" | "imperial" =
    isMetricDistance(carryUnit) || isMetricSpeed(speedUnit) ? "metric" : "imperial";
  const unitKnown =
    ["yds", "yd", "m", "ft"].includes((carryUnit ?? "").toLowerCase()) ||
    ["mph", "m/s", "ms", "km/h", "kmh"].includes((speedUnit ?? "").toLowerCase().replace(/\s+/g, ""));

  const warnings: string[] = [];
  if (!unitKnown) {
    warnings.push(
      "Could not tell which units this file is in — distances are assumed to be yards and speeds mph. Check the preview numbers before saving.",
    );
  }
  if (cols.side === -1) {
    warnings.push(
      "No Side / Lateral column in this file, so offline is unknown — the shots show carry only, and strokes gained cannot be worked out. Add the Side column to the export for the full picture.",
    );
  }
  if (cols.club === -1) {
    warnings.push("No Club column in this file — every shot is filed under one club.");
  }

  const shots: ImportShot[] = [];
  const clubs: string[] = [];
  const dates = new Map<string, number>();
  let summaryRowsSkipped = 0;

  for (const r of rows.slice(dataStart, dataStart + 5000)) {
    // A shot row has a numeric Shot number. Summary rows (Avg/Dev)
    // and blank rows are skipped — the Avg row DOES carry numbers
    // (mean carry etc.), so the Shot column is the only safe test.
    if (cols.shot >= 0) {
      const shotRaw = (r[cols.shot] ?? "").trim();
      if (!/^\d+$/.test(shotRaw)) {
        if (shotRaw !== "") summaryRowsSkipped++;
        continue;
      }
    }
    const carryRaw = cols.carry >= 0 ? (r[cols.carry] ?? "") : "";
    const carry = parseNum(carryRaw);
    const ballRaw = cols.ballSpeed >= 0 ? (r[cols.ballSpeed] ?? "") : "";
    const ball = parseNum(ballRaw);
    if (carry == null && ball == null) continue; // blank / summary row

    const clubRaw =
      cols.club >= 0 ? (r[cols.club] ?? "").trim() : "";
    const club = clubRaw || "Unknown club";
    if (!clubs.includes(club)) clubs.push(club);

    const sideRaw = cols.side >= 0 ? (r[cols.side] ?? "") : "";
    const sideSigned = parseSide(sideRaw);
    const dateCell = cols.date >= 0 ? parseCsvDateCell(r[cols.date] ?? "") : null;
    if (dateCell) dates.set(dateCell, (dates.get(dateCell) ?? 0) + 1);

    const extra: Record<string, number | null> = {};
    header.forEach((h, i) => {
      if (i === cols.shot || i === cols.club || i === cols.ballSpeed || i === cols.clubSpeed ||
          i === cols.smash || i === cols.carry || i === cols.total || i === cols.side ||
          i === cols.totalSide || i === cols.spin || i === cols.launch || i === cols.attackAngle ||
          i === cols.clubPath || i === cols.faceAngle || i === cols.faceToPath ||
          i === cols.dynamicLoft || i === cols.date) return;
      const v = parseNum(r[i] ?? "");
      if (v != null) extra[h.name] = v;
    });

    shots.push({
      shotNumber: shots.length + 1,
      club,
      ballSpeedMph: ball != null ? round1(speedToMph(ball, speedUnit)) : null,
      clubSpeedMph:
        cols.clubSpeed >= 0
          ? (() => {
              const v = parseNum(r[cols.clubSpeed] ?? "");
              return v != null ? round1(speedToMph(v, speedUnit)) : null;
            })()
          : null,
      smash: cols.smash >= 0 ? parseNum(r[cols.smash] ?? "") : null,
      carryYds: carry != null ? round1(distToYards(carry, carryUnit)) : null,
      totalYds:
        cols.total >= 0
          ? (() => {
              const v = parseNum(r[cols.total] ?? "");
              return v != null ? round1(distToYards(v, carryUnit)) : null;
            })()
          : null,
      offlineYds:
        sideSigned != null ? round1(distToYards(sideSigned, sideUnit)) : null,
      spinRpm: cols.spin >= 0 ? parseNum(r[cols.spin] ?? "") : null,
      launchAngle: cols.launch >= 0 ? parseNum(r[cols.launch] ?? "") : null,
      attackAngle: cols.attackAngle >= 0 ? parseNum(r[cols.attackAngle] ?? "") : null,
      clubPath: cols.clubPath >= 0 ? parseNum(r[cols.clubPath] ?? "") : null,
      faceAngle: cols.faceAngle >= 0 ? parseNum(r[cols.faceAngle] ?? "") : null,
      faceToPath: cols.faceToPath >= 0 ? parseNum(r[cols.faceToPath] ?? "") : null,
      dynamicLoft: cols.dynamicLoft >= 0 ? parseNum(r[cols.dynamicLoft] ?? "") : null,
      extra,
    });
  }

  if (!shots.length) {
    return { error: "No shots found in that file — check it is a launch-monitor session export with shot rows in it." };
  }
  if (summaryRowsSkipped > 0) {
    warnings.push(
      `${summaryRowsSkipped} summary row${summaryRowsSkipped === 1 ? "" : "s"} (Avg / Dev) at the foot of the file ${summaryRowsSkipped === 1 ? "was" : "were"} left out — only numbered shots are imported.`,
    );
  }

  let sessionDate: string | null = null;
  let bestCount = 0;
  for (const [d, c] of dates) {
    if (c > bestCount) {
      bestCount = c;
      sessionDate = d;
    }
  }
  if (!sessionDate) sessionDate = dateFromFilename(filename);
  if (!sessionDate) {
    warnings.push("No date in this file or its filename — pick the session date on the confirm screen.");
  }

  const columnsFound = (Object.keys(cols) as Array<keyof CsvColMap>)
    .filter((k) => cols[k] >= 0)
    .map((k) => rows[headerIdx][cols[k]].trim());

  return {
    source: guessSource(header.map((h) => h.name), filename),
    sourceUrl: null,
    sourceFilename: filename,
    sessionDate,
    playerName: "",
    clubs,
    shotCount: shots.length,
    shots,
    warnings,
    unitsSource,
    columnsFound,
  };
}

/* ------------------------------------------------------------------ */
/* Scoring + summaries                                                 */
/* ------------------------------------------------------------------ */

/**
 * Strokes gained on one practice shot, Combine-style: played at a
 * target `targetYards` away, finishing `finishYards` from it
 * (straight-line distance from the finish point to the target).
 * Returns null when there is no target, no carry, or no offline —
 * SG is never invented for a targetless shot.
 */
export function scorePracticeShot(shot: ImportShot, targetYards: number | null): number | null {
  if (targetYards == null || !Number.isFinite(targetYards) || targetYards <= 0) return null;
  if (shot.carryYds == null || shot.offlineYds == null) return null;
  const finishYards = Math.hypot(targetYards - shot.carryYds, shot.offlineYds);
  return round1(combineShotSG(targetYards, finishYards, "scratch"));
}

export type PracticeShotSummary = {
  shots: number;
  avgCarryYds: number | null;
  carryStddevYds: number | null;
  avgBallMph: number | null;
  /** Mean signed offline (negative = left bias, positive = right). */
  avgOfflineYds: number | null;
  /** Mean absolute offline — how far offline on average, either side. */
  meanAbsOfflineYds: number | null;
  missLeft: number;
  missRight: number;
  avgSg: number | null;
  scoredShots: number;
};

function meanOrNull(xs: number[]): number | null {
  return xs.length ? avg(xs) : null;
}

function stddevOrNull(xs: number[]): number | null {
  if (xs.length < 2) return null;
  const m = avg(xs) as number;
  const variance = xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1);
  return Math.sqrt(variance);
}

/** Averages + consistency (standard deviation) for a set of shots,
 * plus the SG average over the shots that have one. */
export function summarisePracticeShots(
  shots: Array<Pick<ImportShot, "carryYds" | "ballSpeedMph" | "offlineYds"> & { sg?: number | null }>,
): PracticeShotSummary {
  const carries = shots.map((s) => s.carryYds).filter((v): v is number => v != null);
  const balls = shots.map((s) => s.ballSpeedMph).filter((v): v is number => v != null);
  const offs = shots.map((s) => s.offlineYds).filter((v): v is number => v != null);
  const sgs = shots.map((s) => s.sg).filter((v): v is number => v != null);
  return {
    shots: shots.length,
    avgCarryYds: meanOrNull(carries) != null ? round1(meanOrNull(carries) as number) : null,
    carryStddevYds: stddevOrNull(carries) != null ? round1(stddevOrNull(carries) as number) : null,
    avgBallMph: meanOrNull(balls) != null ? round1(meanOrNull(balls) as number) : null,
    avgOfflineYds: meanOrNull(offs) != null ? round1(meanOrNull(offs) as number) : null,
    meanAbsOfflineYds:
      offs.length ? round1(avg(offs.map((v) => Math.abs(v))) as number) : null,
    missLeft: offs.filter((v) => v < -0.5).length,
    missRight: offs.filter((v) => v > 0.5).length,
    avgSg: sgs.length ? round1(avg(sgs) as number) : null,
    scoredShots: sgs.length,
  };
}
