import type { SupabaseClient } from "@supabase/supabase-js";
import { parseMakes } from "@/lib/putting-test";
import { testSource } from "@/lib/launch-monitor";

/**
 * Group sessions — a coach runs a performance session with
 * existing pupils, enters every score themselves, and the app
 * keeps per-test leaderboards plus overall points standings.
 *
 * Results are normal combines / putting_tests rows in each
 * pupil's history, tagged with group_session_id and linked from
 * group_session_results (one row per pupil per session test, so
 * re-entering updates the same test row). Schema:
 * supabase/schema-group-sessions.sql.
 *
 * This module is server-side (pages and actions): the standings
 * maths is pure, the fetch helpers take whichever Supabase client
 * the caller already has (admin for coach/pupil session views,
 * where scope is re-checked in code).
 */

export type GroupSessionKind = "combine" | "putting";

export type GroupSessionRow = {
  id: number;
  coach_id: string;
  name: string;
  session_date: string;
  status: "open" | "finished";
  finished_at: string | null;
  created_at: string;
};

export type GroupSessionTestRow = {
  id: number;
  session_id: number;
  kind: GroupSessionKind;
  label: string;
  sort_order: number;
};

export type GroupSessionResultRow = {
  id: number;
  session_id: number;
  session_test_id: number;
  pupil_id: string;
  combine_id: number | null;
  putting_test_id: number | null;
};

/** The tests a coach can put in a session at creation. A second
 * round of either test is its own leaderboard and its own points. */
export const SESSION_TEST_OPTIONS: {
  id: string;
  kind: GroupSessionKind;
  label: string;
  blurb: string;
}[] = [
  {
    id: "combine",
    kind: "combine",
    label: "Combine test",
    blurb: "Entered by hand, Trackman link or CSV — per pupil, as in the Test Centre.",
  },
  {
    id: "putting",
    kind: "putting",
    label: "Putting test",
    blurb: "Foot by foot, 3 to 20 feet, makes out of 30.",
  },
  {
    id: "combine-2",
    kind: "combine",
    label: "Combine — round 2",
    blurb: "A second Combine in the same session, scored separately.",
  },
  {
    id: "putting-2",
    kind: "putting",
    label: "Putting — round 2",
    blurb: "A second putting test in the same session, scored separately.",
  },
];

/** Points for places 1–8 in one test; 1 point each beyond 8th.
 * Ties share the higher points (and the next place skips, as in
 * golf: 1st, 1st, 3rd). No result yet = 0 points. */
export const SESSION_POINTS = [10, 8, 6, 5, 4, 3, 2, 1] as const;

export function pointsForPlace(place: number): number {
  if (place < 1) return 0;
  return SESSION_POINTS[place - 1] ?? 1;
}

/** One pupil's entered result in one session test, reduced to the
 * raw figure the leaderboard ranks on. */
export type SessionEntry = {
  pupilId: string;
  /** Raw result: Combine total score, or putting makes /30.
   * Null = not entered yet. */
  raw: number | null;
  /** Display form, e.g. "63" or "18/30". */
  rawLabel: string;
  /** Combine source id when kind is combine (direction + label). */
  source?: string | null;
  combineId?: number | null;
  puttingTestId?: number | null;
};

export type TestStanding = {
  pupilId: string;
  raw: number | null;
  rawLabel: string;
  /** 1-based place among entered results; null when not entered. */
  place: number | null;
  points: number;
};

/** Rank one test's entries. Higher raw is better, except a
 * SkyTrak Dynamic Handicap (lower is better) — direction comes
 * from each result's own source, so a mixed-system test still
 * orders sensibly within each system; the coach page warns when
 * sources mix. Entries with no result sit at the bottom on
 * 0 points until entered. */
export function rankTest(entries: SessionEntry[]): TestStanding[] {
  const entered = entries.filter((e) => e.raw != null);
  const key = (e: SessionEntry) =>
    testSource(e.source).direction === "lower" ? -(e.raw as number) : (e.raw as number);
  const sorted = [...entered].sort((a, b) => key(b) - key(a));
  const standings = new Map<string, TestStanding>();
  let place = 0;
  let prevKey: number | null = null;
  sorted.forEach((e, i) => {
    const k = key(e);
    if (prevKey == null || k !== prevKey) {
      place = i + 1;
      prevKey = k;
    }
    standings.set(e.pupilId, {
      pupilId: e.pupilId,
      raw: e.raw,
      rawLabel: e.rawLabel,
      place,
      points: pointsForPlace(place),
    });
  });
  for (const e of entries) {
    if (!standings.has(e.pupilId)) {
      standings.set(e.pupilId, {
        pupilId: e.pupilId,
        raw: null,
        rawLabel: "—",
        place: null,
        points: 0,
      });
    }
  }
  // Entered first in place order, then not-yet-entered in the
  // order the pupils were passed in.
  return [
    ...sorted.map((e) => standings.get(e.pupilId)!),
    ...entries.filter((e) => e.raw == null).map((e) => standings.get(e.pupilId)!),
  ];
}

export type OverallStanding = {
  pupilId: string;
  points: number;
  /** 1-based overall place; ties share the place. */
  place: number;
  /** Per-test points, keyed by session test id. */
  testPoints: Record<number, number>;
};

/** Overall points standings across every test in the session. */
export function overallStandings(
  pupilIds: string[],
  perTest: { testId: number; standings: TestStanding[] }[],
): OverallStanding[] {
  const totals = new Map<string, OverallStanding>();
  for (const pupilId of pupilIds) {
    totals.set(pupilId, { pupilId, points: 0, place: 0, testPoints: {} });
  }
  for (const { testId, standings } of perTest) {
    for (const s of standings) {
      const row = totals.get(s.pupilId);
      if (!row) continue;
      row.points += s.points;
      row.testPoints[testId] = s.points;
    }
  }
  const sorted = [...totals.values()].sort((a, b) => b.points - a.points);
  let place = 0;
  let prev: number | null = null;
  sorted.forEach((row, i) => {
    if (prev == null || row.points !== prev) {
      place = i + 1;
      prev = row.points;
    }
    row.place = place;
  });
  return sorted;
}

/** "1st", "2nd", "3rd", "4th"… */
export function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/* ------------------------------------------------------------------ */
/* Fetching a whole session                                            */
/* ------------------------------------------------------------------ */

export type SessionPupil = {
  id: string;
  full_name: string | null;
  email: string;
  pupil_tier: string | null;
  launch_monitor?: string | null;
};

export type LoadedSession = {
  session: GroupSessionRow;
  pupils: SessionPupil[];
  tests: GroupSessionTestRow[];
  results: GroupSessionResultRow[];
  /** Entries per session test id, in pupil order. */
  entriesByTest: Map<number, SessionEntry[]>;
  /** Full combine rows by id (for edit prefill). */
  combinesById: Map<number, Record<string, unknown>>;
  /** Full putting rows by id (for edit prefill). */
  puttingById: Map<number, Record<string, unknown>>;
};

/** Load a session with attendees, tests and entered results.
 * Returns null when the session does not exist (or the tables do
 * not exist yet — schema-group-sessions.sql not run — so pages
 * render an empty state instead of crashing, as elsewhere).
 * Scope (own session / participant) is the caller's check. */
export async function loadGroupSession(
  supabase: SupabaseClient,
  sessionId: number,
): Promise<LoadedSession | null> {
  try {
    const { data: session, error } = await supabase
      .from("group_sessions")
      .select("*")
      .eq("id", sessionId)
      .maybeSingle();
    if (error || !session) return null;

    const [{ data: pupilRows }, { data: tests }, { data: results }] =
      await Promise.all([
        supabase
          .from("group_session_pupils")
          .select("pupil_id")
          .eq("session_id", sessionId),
        supabase
          .from("group_session_tests")
          .select("*")
          .eq("session_id", sessionId)
          .order("sort_order", { ascending: true })
          .order("id", { ascending: true }),
        supabase
          .from("group_session_results")
          .select("*")
          .eq("session_id", sessionId),
      ]);
    const pupilIds = (pupilRows ?? []).map(
      (r: { pupil_id: string }) => r.pupil_id,
    );
    const { data: profiles } = pupilIds.length
      ? await supabase
          .from("profiles")
          .select("id, full_name, email, pupil_tier, launch_monitor")
          .in("id", pupilIds)
      : { data: [] };
    const profileById = new Map(
      (profiles ?? []).map((p: SessionPupil) => [p.id, p]),
    );
    const pupils = pupilIds
      .map((id) => profileById.get(id))
      .filter((p): p is SessionPupil => !!p)
      .sort((a, b) =>
        (a.full_name ?? a.email).localeCompare(b.full_name ?? b.email),
      );

    const resultRows = (results ?? []) as GroupSessionResultRow[];
    const combineIds = resultRows
      .map((r) => r.combine_id)
      .filter((v): v is number => v != null);
    const puttingIds = resultRows
      .map((r) => r.putting_test_id)
      .filter((v): v is number => v != null);
    const [{ data: combines }, { data: putting }] = await Promise.all([
      combineIds.length
        ? supabase.from("combines").select("*").in("id", combineIds)
        : Promise.resolve({ data: [] }),
      puttingIds.length
        ? supabase.from("putting_tests").select("*").in("id", puttingIds)
        : Promise.resolve({ data: [] }),
    ]);
    const combinesById = new Map<number, Record<string, unknown>>(
      (combines ?? []).map((c: Record<string, unknown>) => [
        c.id as number,
        c,
      ]),
    );
    const puttingById = new Map<number, Record<string, unknown>>(
      (putting ?? []).map((c: Record<string, unknown>) => [
        c.id as number,
        c,
      ]),
    );

    const entriesByTest = new Map<number, SessionEntry[]>();
    for (const test of (tests ?? []) as GroupSessionTestRow[]) {
      entriesByTest.set(
        test.id,
        pupils.map((pupil) => {
          const result = resultRows.find(
            (r) => r.session_test_id === test.id && r.pupil_id === pupil.id,
          );
          if (!result) {
            return { pupilId: pupil.id, raw: null, rawLabel: "—" };
          }
          if (test.kind === "combine" && result.combine_id != null) {
            const row = combinesById.get(result.combine_id);
            const raw = row ? Number(row.total_score) : null;
            return {
              pupilId: pupil.id,
              raw: raw != null && Number.isFinite(raw) ? raw : null,
              rawLabel:
                raw != null && Number.isFinite(raw) ? String(raw) : "—",
              source: (row?.source as string | null) ?? null,
              combineId: result.combine_id,
            };
          }
          if (test.kind === "putting" && result.putting_test_id != null) {
            const row = puttingById.get(result.putting_test_id);
            if (!row) {
              return {
                pupilId: pupil.id,
                raw: null,
                rawLabel: "—",
                puttingTestId: result.putting_test_id,
              };
            }
            const makes = parseMakes(row.makes_json);
            const total = Object.values(makes).reduce((s, v) => s + v, 0);
            return {
              pupilId: pupil.id,
              raw: total,
              rawLabel: `${total}/30`,
              puttingTestId: result.putting_test_id,
            };
          }
          return { pupilId: pupil.id, raw: null, rawLabel: "—" };
        }),
      );
    }

    return {
      session: session as GroupSessionRow,
      pupils,
      tests: (tests ?? []) as GroupSessionTestRow[],
      results: resultRows,
      entriesByTest,
      combinesById,
      puttingById,
    };
  } catch {
    return null;
  }
}

/** Per-test standings + overall for a loaded session. */
export function sessionStandings(loaded: LoadedSession) {
  const perTest = loaded.tests.map((test) => ({
    test,
    standings: rankTest(loaded.entriesByTest.get(test.id) ?? []),
  }));
  const overall = overallStandings(
    loaded.pupils.map((p) => p.id),
    perTest.map(({ test, standings }) => ({ testId: test.id, standings })),
  );
  return { perTest, overall };
}

/* ------------------------------------------------------------------ */
/* Entry-time scope checks (used by the test-entry actions)            */
/* ------------------------------------------------------------------ */

export type SessionCell = {
  session: GroupSessionRow;
  test: GroupSessionTestRow;
  /** Existing result link for this pupil in this test, if any —
   * re-entering updates the linked test row. */
  existing: GroupSessionResultRow | null;
};

/** Validate that a coach may enter a result into a session cell:
 * the session is theirs, still open, the pupil is attending, and
 * the test kind matches the entry route. Returns the cell or an
 * error message. */
export async function checkSessionCell(
  admin: SupabaseClient,
  coachId: string,
  sessionTestId: number,
  pupilId: string,
  kind: GroupSessionKind,
): Promise<{ cell: SessionCell } | { error: string }> {
  const { data: test } = await admin
    .from("group_session_tests")
    .select("*")
    .eq("id", sessionTestId)
    .maybeSingle();
  if (!test) return { error: "That group session test was not found." };
  const testRow = test as GroupSessionTestRow;
  if (testRow.kind !== kind) {
    return { error: "That result does not belong in this session test." };
  }
  const { data: session } = await admin
    .from("group_sessions")
    .select("*")
    .eq("id", testRow.session_id)
    .maybeSingle();
  if (!session) return { error: "That group session was not found." };
  const sessionRow = session as GroupSessionRow;
  if (sessionRow.coach_id !== coachId) {
    return { error: "That group session is not one of yours." };
  }
  if (sessionRow.status !== "open") {
    return {
      error: "That group session is finished — reopen it to change results.",
    };
  }
  const { data: attendee } = await admin
    .from("group_session_pupils")
    .select("pupil_id")
    .eq("session_id", sessionRow.id)
    .eq("pupil_id", pupilId)
    .maybeSingle();
  if (!attendee) {
    return { error: "That pupil is not in this group session." };
  }
  const { data: existing } = await admin
    .from("group_session_results")
    .select("*")
    .eq("session_test_id", sessionTestId)
    .eq("pupil_id", pupilId)
    .maybeSingle();
  return {
    cell: {
      session: sessionRow,
      test: testRow,
      existing: (existing as GroupSessionResultRow | null) ?? null,
    },
  };
}

/** Link a saved test row into its session cell (insert or replace
 * the link). The test row itself is tagged separately by the
 * caller via group_session_id. */
export async function linkSessionResult(
  admin: SupabaseClient,
  cell: SessionCell,
  pupilId: string,
  link: { combineId?: number; puttingTestId?: number },
): Promise<{ error: string } | { ok: true }> {
  const { error } = await admin.from("group_session_results").upsert(
    {
      session_id: cell.session.id,
      session_test_id: cell.test.id,
      pupil_id: pupilId,
      combine_id: link.combineId ?? null,
      putting_test_id: link.puttingTestId ?? null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "session_test_id,pupil_id" },
  );
  if (error) return { error: error.message };
  return { ok: true };
}
