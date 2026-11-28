/**
 * Trackman Combine link import — reads a shared Trackman dynamic
 * report link and pulls the Combine numbers out of Trackman's own
 * report feed, so nobody has to type them in by hand.
 *
 * How it works (verified against a real shared link, 28 Nov 2026):
 *   - The link is a web-dynamic-reports.trackmangolf.com page, a
 *     JavaScript app. The numbers are NOT in its HTML — on load the
 *     app POSTs to
 *       https://golf-player-activities.trackmangolf.com/api/reports/getreport
 *     with { ReportId } and gets the full report JSON back.
 *   - That endpoint needs NO login, cookie or API key: a plain POST
 *     with just the report id returns HTTP 200 with the Combine
 *     data. A bad id returns HTTP 404 with an empty body.
 *   - We call the same endpoint server-side, with only the report id
 *     from the pasted link. We never ask for, store or use the
 *     user's Trackman login, and we never fetch anything behind a
 *     login. Only the report id in the shared link is used.
 *
 * Units in Trackman's JSON are METRIC (metres) even when the report
 * says InYards — the web app converts for display. We convert the
 * same way: metres -> yards (x1.09361), rounded to 1 decimal.
 *
 * What the feed does NOT contain: Strokes Gained figures (those are
 * worked out in TPP from the Combine data / entered by hand), and
 * putting (the Combine does not test it). So sg_* stay 0 / null on
 * an imported test, exactly like a hand-entered one.
 *
 * Privacy: the feed returns the player's name, email and birthday.
 * We only ever use the NAME, to show the coach/pupil whose test this
 * is on the confirm screen. Email and birthday are never read,
 * stored or displayed.
 */

const REPORTS_API = "https://golf-player-activities.trackmangolf.com/api/reports/getreport";

export type TrackmanLink = {
  reportId: string;
  altitude: number | null;
  temperature: number | null;
  ballType: string | null;
};

export type ParsedYardage = {
  /** "60".."180" — the target distance in yards, as the report has it. */
  yardage: string;
  /** Trackman score for the target (0–100). */
  score: number;
  /** Average distance from the pin, in yards. */
  distanceFromPinYds: number;
};

export type ParsedCombine = {
  reportId: string;
  /** Player name from the report, for the confirm screen only. */
  playerName: string;
  testDate: string; // YYYY-MM-DD
  totalScore: number;
  yardages: ParsedYardage[];
  driveDistanceYds: number | null;
  /** Mean absolute distance offline, yards (see below). */
  driveOfflineYds: number | null;
};

const M_TO_YDS = 1.09361;
const round1 = (v: number) => Math.round(v * 10) / 10;
const mToYds = (m: number) => round1(m * M_TO_YDS);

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

/**
 * Pull the report id (and the normalisation settings, when the link
 * carries them) out of a pasted Trackman link. Accepts the full
 * web-dynamic-reports.trackmangolf.com URL, or a bare report UUID.
 */
export function parseTrackmanLink(raw: string): TrackmanLink | { error: string } {
  const text = (raw ?? "").trim();
  if (!text) return { error: "Paste the Trackman report link first." };
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (uuid.test(text)) return { reportId: text.toLowerCase(), altitude: null, temperature: null, ballType: null };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { error: "That does not look like a Trackman report link. Copy the link from myTrackman / Trackman Golf and paste the whole thing." };
  }
  if (url.hostname !== "web-dynamic-reports.trackmangolf.com") {
    return { error: "That link is not a Trackman dynamic report link — it should start with web-dynamic-reports.trackmangolf.com." };
  }
  const reportId = url.searchParams.get("r") ?? url.searchParams.get("ReportId") ?? "";
  if (!uuid.test(reportId)) {
    return { error: "Could not find a report id in that link. Make sure you pasted the full link, including the ?r= part." };
  }
  const alt = url.searchParams.get("nd_altitude");
  const temp = url.searchParams.get("nd_temperature");
  return {
    reportId: reportId.toLowerCase(),
    altitude: alt != null && alt !== "" && Number.isFinite(Number(alt)) ? Number(alt) : null,
    temperature: temp != null && temp !== "" && Number.isFinite(Number(temp)) ? Number(temp) : null,
    ballType: url.searchParams.get("nd_ballType") || null,
  };
}

/** Fetch the raw report JSON from Trackman's report feed. Throws a
 * plain-English error when the report cannot be read. */
export async function fetchTrackmanReport(link: TrackmanLink): Promise<unknown> {
  const body: Record<string, unknown> = { ReportId: link.reportId };
  if (link.altitude != null) body.Altitude = link.altitude;
  if (link.temperature != null) body.Temperature = link.temperature;
  if (link.ballType) body.BallType = link.ballType;
  let res: Response;
  try {
    res = await fetch(REPORTS_API, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error("Could not reach Trackman to read that report. Check your connection and try again.");
  }
  if (res.status === 404) {
    throw new Error("Trackman could not find a report with that id. Check the link is the full shared report link and try again.");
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

/** Target code from the feed ("S;6", "S;13", "D") -> yardage label.
 * The yardage itself comes from the shots' LengthToTarget, so this
 * is only a fallback when a group has no shots with a target. */
const TARGET_FALLBACK: Record<string, string> = {
  "S;6": "60",
  "S;7": "70",
  "S;8": "80",
  "S;9": "90",
  "S;10": "100",
  "S;11": "120",
  "S;13": "140",
  "S;15": "160",
  "S;17": "180",
};

/**
 * Turn the raw feed JSON into the numbers TPP stores. Returns an
 * error string instead of throwing when the report is not a Combine.
 *
 * Mapping (checked against the live report page, 28 Nov 2026):
 *   - total score: TestResult.Statistics.AvgScore
 *   - test date: the report Time (or the first group's Date)
 *   - per yardage: StrokeGroups, yardage from the shots' mean
 *     LengthToTarget (metres -> yards); score = AvgScore; distance
 *     from pin = AvgDistanceFromPin (metres -> yards). The report's
 *     real yardages are 60/70/80/90/100/120/140/160/180 — there is
 *     no 150-yard target, so no 150 value is ever invented.
 *   - drive (Target "D"): distance = mean Total (metres -> yards);
 *     offline = mean ABSOLUTE TotalSide (metres -> yards). Absolute,
 *     because the signed mean cancels left against right — on the
 *     test report it would read ~4 yds when the shots actually
 *     finished ~18 yds offline on average.
 */
export function parseCombineReport(raw: unknown, reportId = ""): ParsedCombine | { error: string } {
  if (!isRecord(raw)) return { error: "Trackman returned something unexpected for that report." };
  if (raw.Kind !== "combineTestReport") {
    return { error: "That link is not a Trackman Combine report — it looks like a different kind of Trackman report. Open a Combine test in Trackman and share that link." };
  }
  const groups = Array.isArray(raw.StrokeGroups) ? raw.StrokeGroups : [];
  if (!groups.length) return { error: "That Combine report has no shot groups in it." };
  const testResult = isRecord(raw.TestResult) ? raw.TestResult : {};
  const stats = isRecord(testResult.Statistics) ? testResult.Statistics : {};
  const totalScore = num(stats.AvgScore);
  if (totalScore == null) return { error: "That Combine report has no total score in it." };

  const timeRaw = typeof raw.Time === "string" ? raw.Time : "";
  const firstDate = isRecord(groups[0]) && typeof groups[0].Date === "string" ? (groups[0].Date as string) : "";
  const testDate = (timeRaw || firstDate).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(testDate)) {
    return { error: "That Combine report has no usable test date in it." };
  }
  const firstPlayer = isRecord(groups[0]) && isRecord(groups[0].Player) ? groups[0].Player : {};
  const playerName = typeof firstPlayer.Name === "string" ? firstPlayer.Name : "Unknown player";

  const yardages: ParsedYardage[] = [];
  let driveDistanceYds: number | null = null;
  let driveOfflineYds: number | null = null;

  for (const g of groups) {
    if (!isRecord(g)) continue;
    const target = typeof g.Target === "string" ? g.Target : "";
    const strokes = Array.isArray(g.Strokes) ? g.Strokes : [];
    const measurements = strokes
      .map((s) => (isRecord(s) && isRecord(s.Measurement) ? (s.Measurement as Record<string, unknown>) : null))
      .filter((m): m is Record<string, unknown> => m !== null);
    const score = num(g.AvgScore);

    if (target === "D") {
      const totals = measurements.map((m) => num(m.Total)).filter((v): v is number => v != null);
      const sides = measurements.map((m) => num(m.TotalSide)).filter((v): v is number => v != null);
      const d = avg(totals);
      const o = avg(sides.map((v) => Math.abs(v)));
      driveDistanceYds = d != null ? mToYds(d) : null;
      driveOfflineYds = o != null ? mToYds(o) : null;
      continue;
    }

    const lengths = measurements.map((m) => num(m.LengthToTarget)).filter((v): v is number => v != null);
    const meanLen = avg(lengths);
    const yardage =
      meanLen != null
        ? String(Math.round(meanLen * M_TO_YDS))
        : (TARGET_FALLBACK[target] ?? null);
    if (!yardage || score == null) continue;
    const distFromPin = num(g.AvgDistanceFromPin);
    yardages.push({
      yardage,
      score: round1(score),
      distanceFromPinYds: distFromPin != null ? mToYds(distFromPin) : 0,
    });
  }

  if (!yardages.length) return { error: "That Combine report has no yardage scores in it." };
  yardages.sort((a, b) => Number(a.yardage) - Number(b.yardage));
  return { reportId, playerName, testDate, totalScore: round1(totalScore), yardages, driveDistanceYds, driveOfflineYds };
}

/** The scores_json TPP stores: distance from pin (yards) by
 * yardage. The driver has no pin, so it is not in here. */
export function scoresJsonFromParsed(p: ParsedCombine): Record<string, number> {
  const out: Record<string, number> = {};
  for (const y of p.yardages) out[y.yardage] = y.distanceFromPinYds;
  return out;
}
