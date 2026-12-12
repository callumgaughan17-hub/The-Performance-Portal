"use server";

import { revalidatePath } from "next/cache";
import {
  IMPORT_FORMATS,
  buildSummaryLeg,
  type ImportMatchInput,
  type ImportSource,
} from "@/lib/darts-import";
import { createAdminClient } from "@/lib/supabase/server";
import { getOrCreateDartsPlayer, requireDartsFounder } from "../data";

/**
 * Import saves — Stage 5 (CSV / screenshot / manual).
 *
 * Every route lands as a darts_matches row (source says where it
 * came from, source_detail keeps the confirmed fields + raw CSV
 * row) plus one summary darts_legs row where the data honestly
 * allows (see buildSummaryLeg). The founder gate runs again
 * server-side and everything is validated/clamped here — client
 * numbers are never trusted as-is.
 */

export type ImportSaveResult =
  | { ok: true; matchId: number }
  | { ok: false; error: string };

export type ImportBulkResult =
  | { ok: true; saved: number }
  | { ok: false; error: string; saved: number };

const SOURCES = new Set<ImportSource>([
  "csv",
  "dartsmind",
  "dartcounter",
  "manual",
]);
const FORMATS = new Set(IMPORT_FORMATS.map((f) => f.value));

function clampInt(
  value: unknown,
  min: number,
  max: number,
): number | null {
  if (value == null || value === "") return null;
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, n));
}

function clampFloat(
  value: unknown,
  min: number,
  max: number,
): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
}

/** Validate + clamp a confirm-form input into a storable shape. */
function cleanInput(input: ImportMatchInput): ImportMatchInput | null {
  if (!input || typeof input !== "object") return null;
  const playedAt =
    typeof input.playedAt === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(input.playedAt)
      ? input.playedAt
      : null;
  return {
    playedAt,
    opponentName:
      typeof input.opponentName === "string"
        ? input.opponentName.trim().slice(0, 60) || null
        : null,
    format: FORMATS.has(input.format as never) ? input.format : "match",
    legsWon: clampInt(input.legsWon, 0, 30) ?? 0,
    legsLost: clampInt(input.legsLost, 0, 30) ?? 0,
    average: clampFloat(input.average, 0, 180),
    first9Average: clampFloat(input.first9Average, 0, 180),
    dartsThrown: clampInt(input.dartsThrown, 0, 2000),
    scored: clampInt(input.scored, 0, 20000),
    highestCheckout: clampInt(input.highestCheckout, 2, 170),
    oneEighties: clampInt(input.oneEighties, 0, 100),
    tonFortyPlus: clampInt(input.tonFortyPlus, 0, 200),
    tonPlus: clampInt(input.tonPlus, 0, 500),
  };
}

async function insertImportedMatch(
  playerId: number,
  source: ImportSource,
  rawInput: ImportMatchInput,
  rawDetail: Record<string, unknown> | null,
): Promise<ImportSaveResult> {
  const input = cleanInput(rawInput);
  if (!input) return { ok: false, error: "That match couldn't be read." };
  const summaryLeg = buildSummaryLeg(input);
  if (
    input.legsWon + input.legsLost === 0 &&
    !summaryLeg &&
    input.average == null
  ) {
    return {
      ok: false,
      error:
        "Add at least the legs score or an average — there's nothing to save yet.",
    };
  }

  const admin = createAdminClient();
  const { data: match, error: matchError } = await admin
    .from("darts_matches")
    .insert({
      player_id: playerId,
      opponent_name: input.opponentName,
      format: input.format,
      source,
      source_detail: {
        confirmed: input,
        ...(rawDetail ? { raw: rawDetail } : {}),
      },
      played_at: input.playedAt
        ? new Date(`${input.playedAt}T12:00:00Z`).toISOString()
        : new Date().toISOString(),
      legs_won: input.legsWon,
      legs_lost: input.legsLost,
    })
    .select("id")
    .single();
  if (matchError || !match) {
    return { ok: false, error: "The match couldn't be saved — please try again." };
  }

  if (summaryLeg) {
    const { error: legError } = await admin
      .from("darts_legs")
      .insert({ ...summaryLeg, match_id: match.id });
    if (legError) {
      await admin.from("darts_matches").delete().eq("id", match.id);
      return { ok: false, error: "The match couldn't be saved — please try again." };
    }
  }

  return { ok: true, matchId: match.id as number };
}

function revalidateImportPaths() {
  revalidatePath("/darts");
  revalidatePath("/darts/stats");
  revalidatePath("/darts/coach");
}

export async function saveImportedMatch(input: {
  source: ImportSource;
  match: ImportMatchInput;
}): Promise<ImportSaveResult> {
  const session = await requireDartsFounder();
  const player = await getOrCreateDartsPlayer(session);
  if (!player) {
    return { ok: false, error: "Your darts player record isn't set up yet — try again in a moment." };
  }
  if (!SOURCES.has(input.source)) {
    return { ok: false, error: "That import source isn't recognised." };
  }
  const result = await insertImportedMatch(
    player.id,
    input.source,
    input.match,
    null,
  );
  if (result.ok) revalidateImportPaths();
  return result;
}

/** CSV bulk save — one match per row, raw row kept in
 * source_detail. Stops at the first failure and reports how
 * many landed, so a re-import doesn't silently duplicate. */
export async function saveImportedMatches(input: {
  rows: { match: ImportMatchInput; raw: Record<string, string> }[];
}): Promise<ImportBulkResult> {
  const session = await requireDartsFounder();
  const player = await getOrCreateDartsPlayer(session);
  if (!player) {
    return { ok: false, error: "Your darts player record isn't set up yet — try again in a moment.", saved: 0 };
  }
  const rows = Array.isArray(input.rows) ? input.rows.slice(0, 200) : [];
  if (rows.length === 0) {
    return { ok: false, error: "No rows to import.", saved: 0 };
  }

  let saved = 0;
  for (const row of rows) {
    const raw =
      row.raw && typeof row.raw === "object"
        ? Object.fromEntries(
            Object.entries(row.raw)
              .slice(0, 40)
              .map(([key, value]) => [
                String(key).slice(0, 80),
                String(value).slice(0, 200),
              ]),
          )
        : null;
    const result = await insertImportedMatch(player.id, "csv", row.match, raw);
    if (!result.ok) {
      if (saved > 0) revalidateImportPaths();
      return {
        ok: false,
        error: `Saved ${saved} of ${rows.length} — row ${saved + 1}: ${result.error}`,
        saved,
      };
    }
    saved += 1;
  }

  revalidateImportPaths();
  return { ok: true, saved };
}
