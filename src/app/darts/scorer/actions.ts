"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getOrCreateDartsPlayer, requireDartsFounder } from "../data";

/**
 * Save a finished (or saved-early) scorer match — Stage 2.
 *
 * The client sends the signed-in player's own legs only (mate/bot
 * legs are not stored — the opponent may not have an account).
 * Everything is re-validated and clamped here; the founder gate
 * runs again server-side. Writes use the admin client with scope
 * checked here, same pattern as the rest of the darts module;
 * RLS in schema-darts-stage1.sql is the safety net underneath.
 */

export type SaveScorerLeg = {
  legNumber: number;
  dartsThrown: number;
  scored: number;
  checkoutScore: number | null;
  checkoutDart: string | null;
  won: boolean;
  first9Scored: number | null;
  visits: number[];
  darts: { label: string; value: number }[];
};

export type SaveScorerMatchInput = {
  mode: "mate" | "bot" | "solo";
  opponentName: string | null;
  botLevel: number | null;
  format: string; // 'best_of_3_legs' | 'best_of_5_legs' | 'best_of_7_legs'
  legsWon: number;
  legsLost: number;
  /** Saved before the match finished (save-and-exit). */
  partial: boolean;
  legs: SaveScorerLeg[];
};

export type SaveScorerResult =
  | { ok: true; matchId: number }
  | { ok: false; error: string };

const FORMATS = new Set(["best_of_3_legs", "best_of_5_legs", "best_of_7_legs"]);

function clampInt(value: unknown, min: number, max: number): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export async function saveScorerMatch(
  input: SaveScorerMatchInput,
): Promise<SaveScorerResult> {
  const session = await requireDartsFounder();
  const player = await getOrCreateDartsPlayer(session);
  if (!player) {
    return { ok: false, error: "Your darts player record isn't set up yet — try again in a moment." };
  }
  if (!FORMATS.has(input.format)) {
    return { ok: false, error: "That match format isn't recognised." };
  }
  if (!Array.isArray(input.legs) || input.legs.length === 0) {
    return { ok: false, error: "No completed legs to save yet." };
  }

  const legs = input.legs.slice(0, 15).map((leg, index) => ({
    leg_number: clampInt(leg.legNumber, 1, 15) || index + 1,
    darts_thrown: clampInt(leg.dartsThrown, 0, 300),
    scored: clampInt(leg.scored, 0, 501),
    checkout_score:
      leg.checkoutScore == null ? null : clampInt(leg.checkoutScore, 2, 170),
    checkout_dart:
      typeof leg.checkoutDart === "string"
        ? leg.checkoutDart.slice(0, 8)
        : null,
    won: leg.won === true,
    first9_scored:
      leg.first9Scored == null ? null : clampInt(leg.first9Scored, 0, 540),
    visits: (Array.isArray(leg.visits) ? leg.visits : [])
      .slice(0, 100)
      .map((visit) => clampInt(visit, 0, 180)),
    darts: (Array.isArray(leg.darts) ? leg.darts : [])
      .slice(0, 300)
      .map((dart) => ({
        label: String(dart?.label ?? "").slice(0, 8),
        value: clampInt(dart?.value, 0, 60),
      })),
  }));

  const admin = createAdminClient();
  const { data: match, error: matchError } = await admin
    .from("darts_matches")
    .insert({
      player_id: player.id,
      opponent_name:
        typeof input.opponentName === "string"
          ? input.opponentName.trim().slice(0, 60) || null
          : null,
      format: input.format,
      source: "scorer",
      source_detail: {
        mode: input.mode,
        bot_level: input.mode === "bot" ? clampInt(input.botLevel, 45, 85) : null,
        partial: input.partial === true,
      },
      legs_won: clampInt(input.legsWon, 0, 15),
      legs_lost: clampInt(input.legsLost, 0, 15),
    })
    .select("id")
    .single();
  if (matchError || !match) {
    return { ok: false, error: "The match couldn't be saved — please try again." };
  }

  const { error: legsError } = await admin
    .from("darts_legs")
    .insert(legs.map((leg) => ({ ...leg, match_id: match.id })));
  if (legsError) {
    // Don't leave a match with no legs behind.
    await admin.from("darts_matches").delete().eq("id", match.id);
    return { ok: false, error: "The legs couldn't be saved — please try again." };
  }

  revalidatePath("/darts");
  revalidatePath("/darts/stats");
  return { ok: true, matchId: match.id as number };
}
