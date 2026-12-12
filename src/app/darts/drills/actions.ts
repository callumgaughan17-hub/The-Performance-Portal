"use server";

import { revalidatePath } from "next/cache";
import { DARTS_DRILL_LIBRARY } from "@/lib/darts";
import { createAdminClient } from "@/lib/supabase/server";
import { getOrCreateDartsPlayer, requireDartsFounder } from "../data";

/**
 * Drill tick-off — Stage 4.
 *
 * Library drills live in code (DARTS_DRILL_LIBRARY). Ticking one
 * creates-or-reuses a darts_drills row owned by the player
 * themselves (coach_id = own profile — assignments need a drill
 * row) plus their assignment row with done_at set, so completions
 * are real, coach-visible data, not local state. Unticking the
 * same day clears done_at.
 *
 * Coach-assigned drills toggle their existing assignment row;
 * ownership is checked against the signed-in player's row.
 */

export type DrillActionResult =
  | { ok: true; done: boolean }
  | { ok: false; error: string };

export async function toggleLibraryDrill(
  slug: string,
): Promise<DrillActionResult> {
  const session = await requireDartsFounder();
  const player = await getOrCreateDartsPlayer(session);
  if (!player) {
    return { ok: false, error: "Your darts player record isn't set up yet — try again in a moment." };
  }
  const library = DARTS_DRILL_LIBRARY.find((d) => d.slug === slug);
  if (!library) return { ok: false, error: "That drill isn't recognised." };

  const admin = createAdminClient();

  // Create-or-reuse the player's own drill row for this library drill.
  const { data: existingDrill } = await admin
    .from("darts_drills")
    .select("id")
    .eq("coach_id", session.userId)
    .eq("title", library.title)
    .eq("category", library.category)
    .maybeSingle();

  let drillId = existingDrill?.id as number | undefined;
  if (!drillId) {
    const { data: created, error } = await admin
      .from("darts_drills")
      .insert({
        coach_id: session.userId,
        title: library.title,
        category: library.category,
        instructions: library.instructions,
      })
      .select("id")
      .single();
    if (error || !created) {
      return { ok: false, error: "The drill couldn't be saved — please try again." };
    }
    drillId = created.id as number;
  }

  const { data: assignment } = await admin
    .from("darts_drill_assignments")
    .select("id, done_at")
    .eq("drill_id", drillId)
    .eq("player_id", player.id)
    .maybeSingle();

  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Europe/London",
  });
  const doneToday =
    assignment?.done_at != null &&
    new Date(assignment.done_at).toLocaleDateString("en-CA", {
      timeZone: "Europe/London",
    }) === today;

  const nextDoneAt = doneToday ? null : new Date().toISOString();
  const { error } = assignment
    ? await admin
        .from("darts_drill_assignments")
        .update({ done_at: nextDoneAt })
        .eq("id", assignment.id)
    : await admin.from("darts_drill_assignments").insert({
        drill_id: drillId,
        player_id: player.id,
        done_at: nextDoneAt,
      });
  if (error) {
    return { ok: false, error: "The drill couldn't be saved — please try again." };
  }

  revalidatePath("/darts/drills");
  revalidatePath("/darts");
  return { ok: true, done: !doneToday };
}

export async function toggleAssignedDrill(
  assignmentId: number,
): Promise<DrillActionResult> {
  const session = await requireDartsFounder();
  const player = await getOrCreateDartsPlayer(session);
  if (!player) {
    return { ok: false, error: "Your darts player record isn't set up yet — try again in a moment." };
  }
  const id = Math.round(Number(assignmentId));
  if (!Number.isFinite(id) || id <= 0) {
    return { ok: false, error: "That drill isn't recognised." };
  }

  const admin = createAdminClient();
  const { data: assignment } = await admin
    .from("darts_drill_assignments")
    .select("id, done_at")
    .eq("id", id)
    .eq("player_id", player.id)
    .maybeSingle();
  if (!assignment) {
    return { ok: false, error: "That drill isn't on your list." };
  }

  const nextDoneAt = assignment.done_at ? null : new Date().toISOString();
  const { error } = await admin
    .from("darts_drill_assignments")
    .update({ done_at: nextDoneAt })
    .eq("id", assignment.id)
    .eq("player_id", player.id);
  if (error) {
    return { ok: false, error: "The drill couldn't be saved — please try again." };
  }

  revalidatePath("/darts/drills");
  revalidatePath("/darts");
  return { ok: true, done: nextDoneAt != null };
}
