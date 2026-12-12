"use server";

import { revalidatePath } from "next/cache";
import {
  CHECKOUT_CHALLENGE_TARGETS,
  DOUBLES_TARGETS,
  type DartsTestKind,
} from "@/lib/darts";
import { createAdminClient } from "@/lib/supabase/server";
import { getOrCreateDartsPlayer, requireDartsFounder } from "../data";

/**
 * Save a Test Centre result — Stage 4.
 *
 * The client sends the raw attempt data; the headline score is
 * recomputed here from that data (never trusted from the client)
 * and the stored detail is rebuilt field by field, so nothing
 * oversized or off-shape reaches darts_tests.detail. Founder gate
 * re-checked server-side, same pattern as the scorer save.
 */

export type SaveDartsTestInput = {
  kind: DartsTestKind;
  /** Raw per-test data; shape depends on kind (see builders). */
  detail: Record<string, unknown>;
};

export type SaveDartsTestResult =
  | { ok: true; testId: number; score: number }
  | { ok: false; error: string };

function clampInt(value: unknown, min: number, max: number): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function dartLabels(value: unknown, max: number): string[] {
  return asArray(value)
    .slice(0, max)
    .map((label) => String(label ?? "").slice(0, 8));
}

/** Validate + rebuild detail, returning the recomputed score.
 * Null when the data doesn't match the test's shape. */
function buildResult(
  kind: DartsTestKind,
  detail: Record<string, unknown>,
): { score: number; detail: Record<string, unknown> } | null {
  if (kind === "checkout") {
    const attempts = asArray(detail.attempts);
    if (attempts.length !== CHECKOUT_CHALLENGE_TARGETS.length) return null;
    const clean = attempts.map((raw, i) => {
      const attempt = asRecord(raw);
      const route = dartLabels(attempt.route, 3);
      return {
        target: CHECKOUT_CHALLENGE_TARGETS[i],
        taken: attempt.taken === true,
        dartsUsed: clampInt(attempt.dartsUsed, 1, 3),
        route,
        checkoutDart:
          attempt.taken === true && route.length > 0
            ? route[route.length - 1]
            : null,
      };
    });
    return {
      score: clean.filter((a) => a.taken).length,
      detail: {
        version: 1,
        attempts: clean,
        totalDarts: clean.reduce((sum, a) => sum + a.dartsUsed, 0),
      },
    };
  }

  if (kind === "doubles") {
    const results = asArray(detail.results);
    if (results.length !== DOUBLES_TARGETS.length) return null;
    const clean = results.map((raw, i) => ({
      target: DOUBLES_TARGETS[i],
      darts: clampInt(asRecord(raw).darts, 1, 200),
    }));
    return {
      score: clean.reduce((sum, r) => sum + r.darts, 0),
      detail: {
        version: 1,
        results: clean,
        firstDartHits: clean.filter((r) => r.darts === 1).length,
      },
    };
  }

  if (kind === "scoring") {
    const visits = asArray(detail.visits);
    if (visits.length !== 10) return null;
    const cleanVisits = visits.map((visit) => clampInt(visit, 0, 180));
    const score = cleanVisits.reduce((sum, v) => sum + v, 0);
    return {
      score,
      detail: {
        version: 1,
        visits: cleanVisits,
        darts: dartLabels(detail.darts, 30),
        tonPlus: cleanVisits.filter((v) => v >= 100).length,
        oneEighties: cleanVisits.filter((v) => v === 180).length,
        average: Math.round((score / 10) * 10) / 10,
      },
    };
  }

  if (kind === "bull") {
    const darts = asArray(detail.darts);
    if (darts.length !== 10) return null;
    const clean = darts.map((dart) => {
      const value = clampInt(dart, 0, 50);
      return value === 50 ? 50 : value === 25 ? 25 : 0;
    });
    return {
      score: clean.reduce((sum: number, v) => sum + v, 0),
      detail: {
        version: 1,
        darts: clean,
        bulls: clean.filter((v) => v === 50).length,
        outer25s: clean.filter((v) => v === 25).length,
        misses: clean.filter((v) => v === 0).length,
      },
    };
  }

  return null;
}

export async function saveDartsTest(
  input: SaveDartsTestInput,
): Promise<SaveDartsTestResult> {
  const session = await requireDartsFounder();
  const player = await getOrCreateDartsPlayer(session);
  if (!player) {
    return {
      ok: false,
      error: "Your darts player record isn't set up yet — try again in a moment.",
    };
  }
  const kinds: DartsTestKind[] = ["checkout", "doubles", "scoring", "bull"];
  if (!kinds.includes(input.kind)) {
    return { ok: false, error: "That test isn't recognised." };
  }
  const built = buildResult(input.kind, asRecord(input.detail));
  if (!built) {
    return { ok: false, error: "That test result doesn't look complete — play it through and save again." };
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("darts_tests")
    .insert({
      player_id: player.id,
      kind: input.kind,
      score: built.score,
      detail: built.detail,
    })
    .select("id")
    .single();
  if (error || !data) {
    return { ok: false, error: "The test couldn't be saved — please try again." };
  }

  revalidatePath("/darts/test-centre");
  revalidatePath("/darts");
  return { ok: true, testId: data.id as number, score: built.score };
}
