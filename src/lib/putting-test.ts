import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Putting tests — one row per foot-by-foot assessment (5 putts at
 * each of 3/5/8/10/15/20 ft, makes recorded per distance). The SG
 * figures are computed from the makes, never stored — see
 * puttingTestSG in src/lib/strokes-gained.ts.
 */

/** One row of the putting_tests table, as the app reads it. */
export type PuttingTestRow = {
  id: number;
  pupil_id: string;
  coach_id: string | null;
  test_date: string;
  /** Makes per distance, e.g. {"3": 5, "5": 4, "8": 3, "10": 2, "15": 1, "20": 0}. */
  makes_json: Record<string, number> | null;
  created_at?: string;
};

/** Makes per distance from stored JSON — non-numeric entries dropped. */
export function parseMakes(json: unknown): Record<number, number> {
  if (json && typeof json === "object" && !Array.isArray(json)) {
    const out: Record<number, number> = {};
    for (const [k, v] of Object.entries(json as Record<string, unknown>)) {
      if (typeof v === "number") out[Number(k)] = v;
    }
    return out;
  }
  return {};
}

/**
 * Fetch a pupil's putting tests, oldest first. Returns [] when the
 * table does not exist yet (supabase/schema-putting-tests.sql not
 * run) or the query fails — the pages render empty states, never
 * crash. The code push and the SQL run can happen in either order.
 */
export async function fetchPuttingTests(
  supabase: SupabaseClient,
  pupilId: string,
): Promise<PuttingTestRow[]> {
  try {
    const { data, error } = await supabase
      .from("putting_tests")
      .select("*")
      .eq("pupil_id", pupilId)
      .order("test_date", { ascending: true })
      .order("id", { ascending: true });
    if (error || !data) return [];
    return data as PuttingTestRow[];
  } catch {
    return [];
  }
}
