"use server";

import { revalidatePath } from "next/cache";
import {
  DARTS_DRILL_LIBRARY,
  type DartsDrillCategory,
} from "@/lib/darts";
import { createAdminClient } from "@/lib/supabase/server";
import { getDartsPlayerById, requireDartsFounder } from "../data";

/**
 * Coach-view drill actions — Stage 5.
 *
 * Assign a drill (library or custom) to a squad player and
 * mark/unmark it done. The founder gate runs again server-side;
 * on top of it the player must be in the coach's squad
 * (coach_id = signed-in profile) or the coach must be a founder
 * (everyone who can reach darts while it is hidden — the check
 * is written for the day access widens to the darts coach).
 */

export type CoachDrillResult =
  | { ok: true; done?: boolean }
  | { ok: false; error: string };

const CATEGORIES = new Set<DartsDrillCategory>([
  "scoring",
  "doubles",
  "checkouts",
  "bull",
  "pressure",
]);

async function requireSquadPlayer(playerId: number) {
  const session = await requireDartsFounder();
  const id = Math.round(Number(playerId));
  if (!Number.isFinite(id) || id <= 0) return { session, player: null };
  const player = await getDartsPlayerById(id);
  if (
    !player ||
    (player.coach_id !== session.userId && !session.profile.is_founder)
  ) {
    return { session, player: null };
  }
  return { session, player };
}

export async function assignDartsDrill(input: {
  playerId: number;
  /** Library slug, or null for a custom drill. */
  librarySlug: string | null;
  title: string;
  category: string;
  instructions: string;
}): Promise<CoachDrillResult> {
  const { session, player } = await requireSquadPlayer(input.playerId);
  if (!player) {
    return { ok: false, error: "That player isn't in your squad." };
  }

  const library = input.librarySlug
    ? DARTS_DRILL_LIBRARY.find((d) => d.slug === input.librarySlug)
    : undefined;
  if (input.librarySlug && !library) {
    return { ok: false, error: "That drill isn't recognised." };
  }
  const title = (library?.title ?? input.title ?? "").trim().slice(0, 120);
  const category = (library?.category ??
    input.category) as DartsDrillCategory;
  const instructions = (
    library?.instructions ??
    input.instructions ??
    ""
  )
    .trim()
    .slice(0, 1000);
  if (!title) return { ok: false, error: "Give the drill a title." };
  if (!CATEGORIES.has(category)) {
    return { ok: false, error: "Pick a drill category." };
  }

  const admin = createAdminClient();

  // Create-or-reuse the coach's own drill row for this title, the
  // same pattern as the library tick-off in drills/actions.ts.
  const { data: existingDrill } = await admin
    .from("darts_drills")
    .select("id")
    .eq("coach_id", session.userId)
    .eq("title", title)
    .eq("category", category)
    .maybeSingle();

  let drillId = existingDrill?.id as number | undefined;
  if (!drillId) {
    const { data: created, error } = await admin
      .from("darts_drills")
      .insert({
        coach_id: session.userId,
        title,
        category,
        instructions: instructions || null,
      })
      .select("id")
      .single();
    if (error || !created) {
      return { ok: false, error: "The drill couldn't be saved — please try again." };
    }
    drillId = created.id as number;
  }

  const { data: existingAssignment } = await admin
    .from("darts_drill_assignments")
    .select("id")
    .eq("drill_id", drillId)
    .eq("player_id", player.id)
    .maybeSingle();
  if (existingAssignment) {
    return {
      ok: false,
      error: "That drill is already on this player's list.",
    };
  }

  const { error } = await admin.from("darts_drill_assignments").insert({
    drill_id: drillId,
    player_id: player.id,
    done_at: null,
  });
  if (error) {
    return { ok: false, error: "The drill couldn't be assigned — please try again." };
  }

  revalidatePath(`/darts/coach/${player.id}`);
  revalidatePath("/darts/coach");
  revalidatePath("/darts/drills");
  return { ok: true };
}

export async function toggleSquadDrill(input: {
  playerId: number;
  assignmentId: number;
}): Promise<CoachDrillResult> {
  const { player } = await requireSquadPlayer(input.playerId);
  if (!player) {
    return { ok: false, error: "That player isn't in your squad." };
  }
  const assignmentId = Math.round(Number(input.assignmentId));
  if (!Number.isFinite(assignmentId) || assignmentId <= 0) {
    return { ok: false, error: "That drill isn't recognised." };
  }

  const admin = createAdminClient();
  const { data: assignment } = await admin
    .from("darts_drill_assignments")
    .select("id, done_at")
    .eq("id", assignmentId)
    .eq("player_id", player.id)
    .maybeSingle();
  if (!assignment) {
    return { ok: false, error: "That drill isn't on this player's list." };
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

  revalidatePath(`/darts/coach/${player.id}`);
  revalidatePath("/darts/drills");
  return { ok: true, done: nextDoneAt != null };
}
