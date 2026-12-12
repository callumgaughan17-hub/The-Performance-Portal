import { redirect } from "next/navigation";
import { getSessionProfile, type ProfileRow } from "@/lib/stage2";
import { createAdminClient } from "@/lib/supabase/server";
import {
  canSeeDarts,
  type DartsDrillAssignmentRow,
  type DartsDrillRow,
  type DartsLegRow,
  type DartsMatchRow,
  type DartsPlayerRow,
  type DartsTestRow,
} from "@/lib/darts";

/**
 * Server data for the hidden darts module. Every /darts page goes
 * through requireDartsFounder() (the layout does too, as a second
 * lock): signed-out -> /sign-in, signed-in non-founder -> /.
 *
 * Reads use the admin client with scope checked here, the same
 * pattern as the golf pages; RLS policies in
 * schema-darts-stage1.sql are the safety net underneath.
 *
 * Until schema-darts-stage1.sql has been run live the darts_
 * tables do not exist — every fetch below then returns empty
 * rather than throwing, so the shells render their empty states.
 */

export async function requireDartsFounder(): Promise<{
  userId: string;
  profile: ProfileRow;
}> {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (!canSeeDarts(session.profile)) redirect("/");
  return session;
}

/** The signed-in founder's darts player row, created on first
 * visit so later stages always have a row to attach legs to.
 * Null when the tables are not live yet. */
export async function getOrCreateDartsPlayer(
  session: { userId: string; profile: ProfileRow },
): Promise<DartsPlayerRow | null> {
  try {
    const admin = createAdminClient();
    const { data: existing } = await admin
      .from("darts_players")
      .select("*")
      .eq("profile_id", session.userId)
      .maybeSingle();
    if (existing) return existing as DartsPlayerRow;
    const { data: created } = await admin
      .from("darts_players")
      .insert({
        profile_id: session.userId,
        display_name: session.profile.full_name,
      })
      .select("*")
      .single();
    return (created as DartsPlayerRow) ?? null;
  } catch {
    return null;
  }
}

export type DartsHomeData = {
  player: DartsPlayerRow | null;
  matches: DartsMatchRow[];
  legs: DartsLegRow[];
  tests: DartsTestRow[];
  drills: DartsDrillRow[];
  assignments: DartsDrillAssignmentRow[];
};

/** Everything the darts shells need for one player, newest first.
 * Empty arrays (never a throw) when there is no player row yet or
 * the tables are not live. */
export async function getDartsHomeData(
  player: DartsPlayerRow | null,
): Promise<DartsHomeData> {
  const empty: DartsHomeData = {
    player,
    matches: [],
    legs: [],
    tests: [],
    drills: [],
    assignments: [],
  };
  if (!player) return empty;
  try {
    const admin = createAdminClient();
    const [matchesRes, testsRes, assignmentsRes] = await Promise.all([
      admin
        .from("darts_matches")
        .select("*")
        .eq("player_id", player.id)
        .order("played_at", { ascending: false })
        .limit(50),
      admin
        .from("darts_tests")
        .select("*")
        .eq("player_id", player.id)
        .order("taken_at", { ascending: false })
        .limit(100),
      admin
        .from("darts_drill_assignments")
        .select("*")
        .eq("player_id", player.id)
        .order("created_at", { ascending: false }),
    ]);
    const matches = (matchesRes.data ?? []) as DartsMatchRow[];
    const assignments = (assignmentsRes.data ?? []) as DartsDrillAssignmentRow[];

    const [legsRes, drillsRes] = await Promise.all([
      matches.length
        ? admin
            .from("darts_legs")
            .select("*")
            .in(
              "match_id",
              matches.map((match) => match.id),
            )
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [] }),
      assignments.length
        ? admin
            .from("darts_drills")
            .select("*")
            .in(
              "id",
              assignments.map((assignment) => assignment.drill_id),
            )
        : Promise.resolve({ data: [] }),
    ]);

    return {
      player,
      matches,
      legs: (legsRes.data ?? []) as DartsLegRow[],
      tests: (testsRes.data ?? []) as DartsTestRow[],
      drills: (drillsRes.data ?? []) as DartsDrillRow[],
      assignments,
    };
  } catch {
    return empty;
  }
}

/** All darts players with their coach link, for the coach shell.
 * Founder-gated by the caller. */
export async function getAllDartsPlayers(): Promise<DartsPlayerRow[]> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("darts_players")
      .select("*")
      .order("created_at", { ascending: true });
    return (data ?? []) as DartsPlayerRow[];
  } catch {
    return [];
  }
}

/** One darts player by id, or null. Founder-gated by the caller,
 * who also checks coach ownership before showing anything. */
export async function getDartsPlayerById(
  playerId: number,
): Promise<DartsPlayerRow | null> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("darts_players")
      .select("*")
      .eq("id", playerId)
      .maybeSingle();
    return (data as DartsPlayerRow) ?? null;
  } catch {
    return null;
  }
}

export type DartsSquadEntry = {
  player: DartsPlayerRow;
  matches: DartsMatchRow[];
  legs: DartsLegRow[];
  /** True when this player is in the signed-in coach's squad;
   * founders also see everyone else, labelled. */
  mine: boolean;
};

/** Squad for the coach view (Stage 5): the coach's own players
 * first, then — founders only, which is everyone who can reach
 * darts while it is hidden — every other darts player. Matches
 * and legs are fetched in two queries for the whole squad, capped
 * like getDartsHomeData. */
export async function getDartsSquad(session: {
  userId: string;
  profile: ProfileRow;
}): Promise<DartsSquadEntry[]> {
  const players = await getAllDartsPlayers();
  if (players.length === 0) return [];
  const visible = players.filter(
    (player) =>
      player.coach_id === session.userId || session.profile.is_founder,
  );
  try {
    const admin = createAdminClient();
    const { data: matchesData } = await admin
      .from("darts_matches")
      .select("*")
      .in(
        "player_id",
        visible.map((player) => player.id),
      )
      .order("played_at", { ascending: false })
      .limit(500);
    const matches = (matchesData ?? []) as DartsMatchRow[];
    const { data: legsData } = matches.length
      ? await admin
          .from("darts_legs")
          .select("*")
          .in(
            "match_id",
            matches.map((match) => match.id),
          )
      : { data: [] };
    const legs = (legsData ?? []) as DartsLegRow[];
    const matchPlayer = new Map(matches.map((m) => [m.id, m.player_id]));
    return visible
      .map((player) => ({
        player,
        matches: matches.filter((m) => m.player_id === player.id),
        legs: legs.filter((leg) => matchPlayer.get(leg.match_id) === player.id),
        mine: player.coach_id === session.userId,
      }))
      .sort((a, b) => Number(b.mine) - Number(a.mine));
  } catch {
    return visible.map((player) => ({
      player,
      matches: [],
      legs: [],
      mine: player.coach_id === session.userId,
    }));
  }
}
