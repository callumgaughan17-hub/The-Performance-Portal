/**
 * TPP Darts imports — Stage 5 (12 Dec 2026).
 *
 * Pure helpers shared by the import page (client) and its server
 * actions: CSV parsing + header auto-detection, screenshot OCR
 * text parsing (Dartsmind / DartCounter layouts), and turning a
 * confirmed summary into the darts_matches + summary darts_legs
 * rows the stats pages read.
 *
 * Honesty rules, same as Stage 3: nothing is invented. A summary
 * leg only carries darts/scored when the import actually knows
 * them (darts thrown + average, or darts + scored). An average on
 * its own is kept in source_detail, not back-solved into fake
 * darts. OCR only ever prefills the confirm form — the user
 * checks every field before saving.
 */

export type ImportSource = "csv" | "dartsmind" | "dartcounter" | "manual";

/** The confirm-form fields every import route produces. */
export type ImportMatchInput = {
  /** ISO date (yyyy-mm-dd) or null for today. */
  playedAt: string | null;
  opponentName: string | null;
  format: string;
  legsWon: number;
  legsLost: number;
  average: number | null;
  first9Average: number | null;
  dartsThrown: number | null;
  scored: number | null;
  highestCheckout: number | null;
  oneEighties: number | null;
  tonFortyPlus: number | null;
  tonPlus: number | null;
};

export const IMPORT_FORMATS = [
  { value: "single_leg", label: "Single leg" },
  { value: "best_of_3_legs", label: "Best of 3 legs" },
  { value: "best_of_5_legs", label: "Best of 5 legs" },
  { value: "best_of_7_legs", label: "Best of 7 legs" },
  { value: "best_of_9_legs", label: "Best of 9 legs" },
  { value: "best_of_11_legs", label: "Best of 11 legs" },
  { value: "match", label: "Match (other format)" },
] as const;

export function emptyImportInput(): ImportMatchInput {
  return {
    playedAt: null,
    opponentName: null,
    format: "best_of_5_legs",
    legsWon: 0,
    legsLost: 0,
    average: null,
    first9Average: null,
    dartsThrown: null,
    scored: null,
    highestCheckout: null,
    oneEighties: null,
    tonFortyPlus: null,
    tonPlus: null,
  };
}

/* ------------------------------------------------------------------ */
/* Summary leg derivation.                                             */
/* ------------------------------------------------------------------ */

export type SummaryLeg = {
  leg_number: number;
  darts_thrown: number;
  scored: number;
  checkout_score: number | null;
  checkout_dart: string | null;
  won: boolean;
  first9_scored: number | null;
  visits: number[];
  darts: null;
};

/**
 * One summary leg row for an imported match, or null when there
 * is nothing honest to store (no legs, no darts, no average, no
 * checkout, no ton-plus counts).
 *
 * - darts + scored given: stored as-is.
 * - darts + average: scored = average × darts / 3, capped at
 *   501 per leg played.
 * - average alone: darts/scored stay 0 (average kept in
 *   source_detail) — the leg still counts as played/won and
 *   carries the checkout and ton-plus visits.
 * - first9_scored = first-9 average × 3 (points in nine darts),
 *   only when the leg row represents at least one leg.
 * - visits carries only the known ton-plus visits (180/140/100
 *   buckets, de-duplicated: 140+ and 100+ counts are usually
 *   inclusive, so the lower buckets are the remainder).
 */
export function buildSummaryLeg(input: ImportMatchInput): SummaryLeg | null {
  const legsPlayed = input.legsWon + input.legsLost;
  const darts = input.dartsThrown ?? 0;
  let scored = input.scored ?? 0;
  if (scored === 0 && darts > 0 && input.average != null) {
    scored = Math.round((input.average * darts) / 3);
  }
  const scoredCap = 501 * Math.max(1, legsPlayed);
  scored = Math.min(scored, scoredCap);

  const oneEighties = Math.max(0, input.oneEighties ?? 0);
  const tonForty = Math.max(0, (input.tonFortyPlus ?? 0) - oneEighties);
  const ton = Math.max(
    0,
    (input.tonPlus ?? 0) - (input.tonFortyPlus ?? 0),
  );
  const visits = [
    ...Array.from({ length: Math.min(oneEighties, 50) }, () => 180),
    ...Array.from({ length: Math.min(tonForty, 50) }, () => 140),
    ...Array.from({ length: Math.min(ton, 50) }, () => 100),
  ];

  if (
    legsPlayed === 0 &&
    darts === 0 &&
    input.highestCheckout == null &&
    visits.length === 0
  ) {
    return null;
  }

  return {
    leg_number: 1,
    darts_thrown: darts,
    scored: darts > 0 ? scored : 0,
    checkout_score: input.highestCheckout,
    checkout_dart: null,
    won: input.legsWon > input.legsLost,
    first9_scored:
      input.first9Average != null
        ? Math.min(540, Math.round(input.first9Average * 3))
        : null,
    visits,
    darts: null,
  };
}

/* ------------------------------------------------------------------ */
/* CSV parsing + column mapping.                                       */
/* ------------------------------------------------------------------ */

export type CsvTable = { headers: string[]; rows: string[][] };

/** Small RFC-4180-ish parser: quoted fields, embedded commas and
 * newlines, CRLF, BOM. Enough for spreadsheet/Scolia exports. */
export function parseCsv(text: string): CsvTable {
  const clean = text.replace(/^\uFEFF/, "");
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      record.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i += 1;
      record.push(field);
      field = "";
      if (record.some((cell) => cell.trim() !== "")) records.push(record);
      record = [];
    } else {
      field += ch;
    }
  }
  record.push(field);
  if (record.some((cell) => cell.trim() !== "")) records.push(record);
  if (records.length === 0) return { headers: [], rows: [] };
  const [headers, ...rows] = records;
  return {
    headers: headers.map((h) => h.trim()),
    rows: rows.map((row) =>
      headers.map((_, index) => (row[index] ?? "").trim()),
    ),
  };
}

export type ImportField = keyof ImportMatchInput;

export const IMPORT_FIELDS: { field: ImportField; label: string }[] = [
  { field: "playedAt", label: "Date" },
  { field: "opponentName", label: "Opponent" },
  { field: "format", label: "Format" },
  { field: "legsWon", label: "Legs won" },
  { field: "legsLost", label: "Legs lost" },
  { field: "average", label: "3-dart average" },
  { field: "first9Average", label: "First-9 average" },
  { field: "dartsThrown", label: "Darts thrown" },
  { field: "scored", label: "Points scored" },
  { field: "highestCheckout", label: "Highest checkout" },
  { field: "oneEighties", label: "180s" },
  { field: "tonFortyPlus", label: "140+ visits" },
  { field: "tonPlus", label: "100+ visits" },
];

/** Header synonyms for auto-detection, most specific first. */
const HEADER_SYNONYMS: [ImportField, RegExp][] = [
  ["first9Average", /first[\s_-]*9|first[\s_-]*nine/],
  ["oneEighties", /180/],
  ["tonFortyPlus", /140/],
  ["tonPlus", /100/],
  ["highestCheckout", /highest.*(checkout|finish)|checkout|finish/],
  ["dartsThrown", /darts?\s*(thrown|used|total)?$/],
  ["scored", /points?\s*scored|scored|total\s*score/],
  ["average", /average|avg|ppr|3[\s_-]*dart/],
  ["legsWon", /legs?\s*won|won/],
  ["legsLost", /legs?\s*lost|lost/],
  ["opponentName", /opponent|against|versus|vs\.?/],
  ["format", /format|match\s*type|game\s*type/],
  ["playedAt", /date|played|when/],
];

/** Map each import field to a column index (or -1), guessing from
 * header names. Each column is claimed once, most specific first. */
export function autoDetectMapping(headers: string[]): Record<ImportField, number> {
  const mapping = Object.fromEntries(
    IMPORT_FIELDS.map(({ field }) => [field, -1]),
  ) as Record<ImportField, number>;
  const claimed = new Set<number>();
  const normalised = headers.map((h) => h.toLowerCase().trim());
  for (const [field, pattern] of HEADER_SYNONYMS) {
    const index = normalised.findIndex(
      (header, i) => !claimed.has(i) && pattern.test(header),
    );
    if (index >= 0) {
      mapping[field] = index;
      claimed.add(index);
    }
  }
  return mapping;
}

function parseNumber(cell: string | undefined): number | null {
  if (cell == null) return null;
  const cleaned = cell.replace(/[^0-9.\-]/g, "");
  if (cleaned === "" || cleaned === "-" || cleaned === ".") return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** Normalise a date cell to yyyy-mm-dd. Handles ISO, dd/mm/yyyy
 * and anything Date.parse understands; null when unrecognised. */
export function parseDateCell(cell: string | undefined): string | null {
  if (!cell) return null;
  const trimmed = cell.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const uk = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/.exec(trimmed);
  if (uk) {
    const year = uk[3].length === 2 ? `20${uk[3]}` : uk[3];
    return `${year}-${uk[2].padStart(2, "0")}-${uk[1].padStart(2, "0")}`;
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return null;
}

/** One CSV row -> confirm-form input, via the chosen mapping. */
export function csvRowToInput(
  row: string[],
  mapping: Record<ImportField, number>,
): ImportMatchInput {
  const cell = (field: ImportField) =>
    mapping[field] >= 0 ? row[mapping[field]] : undefined;
  const formatCell = (cell("format") ?? "").toLowerCase();
  const format =
    IMPORT_FORMATS.find(
      (f) =>
        formatCell === f.value ||
        formatCell.replace(/[^a-z0-9]/g, "") ===
          f.label.toLowerCase().replace(/[^a-z0-9]/g, ""),
    )?.value ?? "match";
  return {
    playedAt: parseDateCell(cell("playedAt")),
    opponentName: cell("opponentName")?.trim() || null,
    format,
    legsWon: Math.max(0, Math.round(parseNumber(cell("legsWon")) ?? 0)),
    legsLost: Math.max(0, Math.round(parseNumber(cell("legsLost")) ?? 0)),
    average: parseNumber(cell("average")),
    first9Average: parseNumber(cell("first9Average")),
    dartsThrown:
      parseNumber(cell("dartsThrown")) == null
        ? null
        : Math.round(parseNumber(cell("dartsThrown")) as number),
    scored:
      parseNumber(cell("scored")) == null
        ? null
        : Math.round(parseNumber(cell("scored")) as number),
    highestCheckout:
      parseNumber(cell("highestCheckout")) == null
        ? null
        : Math.round(parseNumber(cell("highestCheckout")) as number),
    oneEighties:
      parseNumber(cell("oneEighties")) == null
        ? null
        : Math.round(parseNumber(cell("oneEighties")) as number),
    tonFortyPlus:
      parseNumber(cell("tonFortyPlus")) == null
        ? null
        : Math.round(parseNumber(cell("tonFortyPlus")) as number),
    tonPlus:
      parseNumber(cell("tonPlus")) == null
        ? null
        : Math.round(parseNumber(cell("tonPlus")) as number),
  };
}

/** Downloadable starter template — headers auto-detect cleanly. */
export const IMPORT_CSV_TEMPLATE = [
  "Date,Opponent,Format,Legs won,Legs lost,3-dart average,First-9 average,Darts thrown,Highest checkout,180s,140+ visits,100+ visits",
  "2026-12-01,DartBot 65,Best of 5 legs,3,1,68.3,69.0,88,40,0,1,4",
  "2026-12-03,Player 1,Best of 5 legs,2,3,61.5,64.2,104,76,0,0,3",
].join("\n");

/* ------------------------------------------------------------------ */
/* Screenshot OCR text parsing.                                        */
/*                                                                     */
/* Tested 12 Dec 2026 against Callum's real screenshots with          */
/* tesseract.js: Dartsmind saved-game image (top crop, greyscale,     */
/* 2x) reads "PPR 68.32 / FIRST 9 PPR 69.0 / DARTS THROWN 22";        */
/* DartCounter leg page reads "88.41 3-dart avg / 17 Darts thrown".   */
/* Patterns below anchor on those labels and range-check every        */
/* value; anything unrecognised stays blank for manual entry.         */
/* ------------------------------------------------------------------ */

export type ScreenshotPrefill = Partial<
  Pick<
    ImportMatchInput,
    | "average"
    | "first9Average"
    | "dartsThrown"
    | "highestCheckout"
    | "legsWon"
    | "legsLost"
    | "oneEighties"
    | "tonFortyPlus"
    | "tonPlus"
  >
>;

function inRange(value: number | null, min: number, max: number): number | null {
  return value != null && value >= min && value <= max ? value : null;
}

function firstMatch(text: string, patterns: RegExp[]): number | null {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match) {
      const value = Number(match[1]);
      if (Number.isFinite(value)) return value;
    }
  }
  return null;
}

/** Parse OCR text from a Dartsmind or DartCounter screenshot into
 * confirm-form prefill values. Only labelled, in-range numbers
 * are returned — the user confirms everything before saving. */
export function parseScreenshotText(
  rawText: string,
  source: "dartsmind" | "dartcounter",
): ScreenshotPrefill {
  const text = rawText.replace(/\s+/g, " ").toUpperCase();
  const prefill: ScreenshotPrefill = {};

  const first9 = inRange(
    firstMatch(text, [
      /FIRST\s*9\s*(?:PPR|AVG|AVERAGE)?\s*[:\-]?\s*(\d{1,3}(?:\.\d+)?)/,
      /FIRST\s*NINE\s*(?:PPR|AVG|AVERAGE)?\s*[:\-]?\s*(\d{1,3}(?:\.\d+)?)/,
    ]),
    10,
    180,
  );
  if (first9 != null) prefill.first9Average = first9;

  // Average: Dartsmind "PPR 68.32" (but not the FIRST 9 PPR line,
  // handled above — strip it first), DartCounter "88.41 3-DART AVG".
  const withoutFirst9 = text.replace(
    /FIRST\s*(?:9|NINE)\s*(?:PPR|AVG|AVERAGE)?\s*[:\-]?\s*\d{1,3}(?:\.\d+)?/g,
    " ",
  );
  const average = inRange(
    firstMatch(withoutFirst9, [
      /(\d{1,3}(?:\.\d+)?)\s*3[\s-]*DART\s*(?:AVG|AVERAGE)/,
      /(?:3[\s-]*DART\s*(?:AVG|AVERAGE)|PPR|MATCH\s*AVG(?:ERAGE)?)\s*[:\-]?\s*(\d{1,3}(?:\.\d+)?)/,
    ]),
    10,
    180,
  );
  if (average != null) prefill.average = average;

  const darts = inRange(
    firstMatch(text, [
      /DARTS\s*THROWN\s*[:\-]?\s*(\d{1,3})/,
      /(\d{1,3})\s*DARTS\s*THROWN/,
    ]),
    9,
    600,
  );
  if (darts != null) prefill.dartsThrown = Math.round(darts);

  // Checkout: a labelled finish ("CHECKOUT 40", "HIGHEST CHECKOUT
  // 121"). A bare "CHECKOUT 100%" is a rate, not a finish — the
  // % check keeps it out.
  const checkoutMatch =
    /(?:HIGHEST\s*)?CHECKOUT\s*(?:SCORE|POINTS)?\s*[:\-]?\s*(\d{1,3})(\s*%)?/.exec(
      text,
    );
  if (checkoutMatch && !checkoutMatch[2]) {
    const checkout = inRange(Number(checkoutMatch[1]), 2, 170);
    if (checkout != null) prefill.highestCheckout = Math.round(checkout);
  }

  // Ton-plus counts when labelled ("180S 2", "140+ 3", "100+ 5").
  const oneEighties = inRange(
    firstMatch(text, [/180\s*S?\s*[:\-x]?\s*(\d{1,2})\b/]),
    0,
    50,
  );
  if (oneEighties != null) prefill.oneEighties = Math.round(oneEighties);
  const tonForty = inRange(
    firstMatch(text, [/140\s*\+\s*[:\-x]?\s*(\d{1,2})\b/]),
    0,
    50,
  );
  if (tonForty != null) prefill.tonFortyPlus = Math.round(tonForty);
  const ton = inRange(
    firstMatch(text, [/100\s*\+\s*[:\-x]?\s*(\d{1,2})\b/]),
    0,
    50,
  );
  if (ton != null) prefill.tonPlus = Math.round(ton);

  // Legs score on a DartCounter match summary ("LEGS 3 - 1").
  if (source === "dartcounter") {
    const legs = /LEGS?\s*[:\-]?\s*(\d{1,2})\s*[-–:]\s*(\d{1,2})/.exec(text);
    if (legs) {
      const won = inRange(Number(legs[1]), 0, 30);
      const lost = inRange(Number(legs[2]), 0, 30);
      if (won != null && lost != null) {
        prefill.legsWon = Math.round(won);
        prefill.legsLost = Math.round(lost);
      }
    }
  }

  return prefill;
}
