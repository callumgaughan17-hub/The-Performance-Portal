"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/server";
import { requireCoach } from "@/app/actions-stage2";
import { createNotification } from "@/lib/notify";
import { fmtDay } from "@/lib/booking";
import {
  SESSION_TEST_OPTIONS,
  loadGroupSession,
  ordinal,
  sessionStandings,
} from "@/lib/group-sessions";

/**
 * Group sessions — coach creates a session from their own roster,
 * enters scores through the existing Test Centre entry routes
 * (see the session handling in actions-stage2.ts), then finishes
 * it to notify pupils of their final position.
 *
 * Every action: requireCoach (frozen/read-only coaches blocked)
 * plus an own-session scope check before any write.
 */

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

/** User-facing validation error: back to the page with a plain
 * message instead of the Next.js error screen. */
function fail(path: string, message: string): never {
  redirect(`${path}?gs_error=${encodeURIComponent(message)}`);
}

/** The coach's own session row, or throw. */
async function ownSession(coachId: string, sessionId: number) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("group_sessions")
    .select("*")
    .eq("id", sessionId)
    .maybeSingle();
  if (!data || data.coach_id !== coachId) {
    throw new Error("That group session is not one of yours.");
  }
  return data;
}

export async function createGroupSession(fd: FormData) {
  const session = await requireCoach();
  const name = str(fd, "name");
  const sessionDate = str(fd, "session_date");
  if (!name) fail("/coach/group-sessions", "Give the session a name.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sessionDate)) {
    fail("/coach/group-sessions", "Pick the session date.");
  }
  const pupilIds = fd
    .getAll("pupil_ids")
    .map((v) => String(v))
    .filter(Boolean);
  if (pupilIds.length < 2) {
    fail("/coach/group-sessions", "Pick at least two pupils for a group session.");
  }
  const testOptionIds = fd.getAll("test_options").map((v) => String(v));
  const tests = SESSION_TEST_OPTIONS.filter((o) =>
    testOptionIds.includes(o.id),
  );
  if (!tests.length) {
    fail("/coach/group-sessions", "Pick at least one test to run in the session.");
  }

  const admin = createAdminClient();
  // Attendees must be the coach's own pupils — anything else in
  // the form is ignored, and the count must still hold.
  const { data: ownPupils } = await admin
    .from("profiles")
    .select("id")
    .eq("coach_id", session.userId)
    .eq("role", "pupil")
    .in("id", pupilIds);
  const attendeeIds: string[] = (ownPupils ?? []).map((p: { id: string }) => p.id);
  if (attendeeIds.length < 2) {
    fail("/coach/group-sessions", "Pick at least two of your own pupils.");
  }

  const { data: created, error } = await admin
    .from("group_sessions")
    .insert({
      coach_id: session.userId,
      name,
      session_date: sessionDate,
      status: "open",
    })
    .select("id")
    .single();
  if (error || !created) {
    throw new Error(error?.message ?? "Could not create the session.");
  }
  const sessionId = created.id as number;

  const { error: pupilError } = await admin
    .from("group_session_pupils")
    .insert(
      attendeeIds.map((pupilId) => ({
        session_id: sessionId,
        pupil_id: pupilId,
      })),
    );
  if (pupilError) throw new Error(pupilError.message);

  const { error: testError } = await admin.from("group_session_tests").insert(
    tests.map((t, i) => ({
      session_id: sessionId,
      kind: t.kind,
      label: t.label,
      sort_order: i,
    })),
  );
  if (testError) throw new Error(testError.message);

  revalidatePath("/coach/group-sessions");
  redirect(`/coach/group-sessions/${sessionId}`);
}

/** Finish a session: lock the standings and tell each pupil
 * where they finished (inbox + email + push). Missing results
 * are allowed — a pupil who left early simply scores 0 for the
 * tests they missed. Finishing again after a reopen re-notifies. */
export async function finishGroupSession(fd: FormData) {
  const session = await requireCoach();
  const sessionId = Number(str(fd, "session_id"));
  if (!Number.isFinite(sessionId)) throw new Error("Session not found.");
  await ownSession(session.userId, sessionId);

  const admin = createAdminClient();
  const loaded = await loadGroupSession(admin, sessionId);
  if (!loaded) throw new Error("That group session was not found.");
  const { overall } = sessionStandings(loaded);
  const enteredCount = loaded.results.filter(
    (r) => r.combine_id != null || r.putting_test_id != null,
  ).length;
  if (enteredCount === 0) {
    fail(
      `/coach/group-sessions/${sessionId}`,
      "Enter at least one result before finishing — or cancel the session below.",
    );
  }

  const { error } = await admin
    .from("group_sessions")
    .update({ status: "finished", finished_at: new Date().toISOString() })
    .eq("id", sessionId)
    .eq("coach_id", session.userId);
  if (error) throw new Error(error.message);

  // Notify best-effort: the session is finished either way.
  const pupilName = new Map(
    loaded.pupils.map((p) => [p.id, p.full_name ?? p.email]),
  );
  for (const row of overall) {
    try {
      await createNotification({
        coachId: session.userId,
        pupilId: row.pupilId,
        recipientRole: "pupil",
        kind: "group_session_result",
        title: `${loaded.session.name} — you finished ${ordinal(row.place)}`,
        body:
          `${ordinal(row.place)} of ${overall.length} with ${row.points} points ` +
          `(${fmtDay(loaded.session.session_date)}). ` +
          `Your test results are in your Test Centre history.`,
      });
    } catch (e) {
      console.error(
        `group session notification failed for ${pupilName.get(row.pupilId)}:`,
        e instanceof Error ? e.message : e,
      );
    }
  }

  revalidatePath("/coach/group-sessions");
  revalidatePath(`/coach/group-sessions/${sessionId}`);
  revalidatePath("/pupil/test-area");
  redirect(`/coach/group-sessions/${sessionId}`);
}

/** Reopen a finished session so results can be corrected.
 * Finishing it again sends fresh position notifications. */
export async function reopenGroupSession(fd: FormData) {
  const session = await requireCoach();
  const sessionId = Number(str(fd, "session_id"));
  if (!Number.isFinite(sessionId)) throw new Error("Session not found.");
  await ownSession(session.userId, sessionId);
  const admin = createAdminClient();
  const { error } = await admin
    .from("group_sessions")
    .update({ status: "open", finished_at: null })
    .eq("id", sessionId)
    .eq("coach_id", session.userId);
  if (error) throw new Error(error.message);
  revalidatePath("/coach/group-sessions");
  revalidatePath(`/coach/group-sessions/${sessionId}`);
  redirect(`/coach/group-sessions/${sessionId}`);
}

/** Clear one entered result while the session is open: removes
 * the link and deletes the underlying test row, so a mistyped
 * score does not linger in the pupil's history. */
export async function clearGroupSessionResult(fd: FormData) {
  const session = await requireCoach();
  const sessionId = Number(str(fd, "session_id"));
  const sessionTestId = Number(str(fd, "session_test_id"));
  const pupilId = str(fd, "pupil_id");
  if (!Number.isFinite(sessionId) || !Number.isFinite(sessionTestId) || !pupilId) {
    throw new Error("Result not found.");
  }
  const own = await ownSession(session.userId, sessionId);
  if (own.status !== "open") {
    fail(`/coach/group-sessions/${sessionId}`, "That group session is finished — reopen it to change results.");
  }
  const admin = createAdminClient();
  const { data: result } = await admin
    .from("group_session_results")
    .select("*")
    .eq("session_id", sessionId)
    .eq("session_test_id", sessionTestId)
    .eq("pupil_id", pupilId)
    .maybeSingle();
  if (result) {
    await admin.from("group_session_results").delete().eq("id", result.id);
    if (result.combine_id != null) {
      await admin
        .from("combines")
        .delete()
        .eq("id", result.combine_id)
        .eq("pupil_id", pupilId);
    }
    if (result.putting_test_id != null) {
      await admin
        .from("putting_tests")
        .delete()
        .eq("id", result.putting_test_id)
        .eq("pupil_id", pupilId);
    }
  }
  revalidatePath(`/coach/group-sessions/${sessionId}`);
  revalidatePath("/coach/test-area");
  revalidatePath("/pupil/test-area");
  revalidatePath("/coach/performance");
  revalidatePath("/pupil/performance");
  redirect(`/coach/group-sessions/${sessionId}`);
}

/** Cancel a session outright: deletes the session and any
 * results entered in it (including from pupils' history), as if
 * it never ran. Notifications already sent cannot be unsent. */
export async function cancelGroupSession(fd: FormData) {
  const session = await requireCoach();
  const sessionId = Number(str(fd, "session_id"));
  if (!Number.isFinite(sessionId)) {
    fail("/coach/group-sessions", "Session not found.");
  }
  await ownSession(session.userId, sessionId);
  const admin = createAdminClient();
  const { data: results } = await admin
    .from("group_session_results")
    .select("combine_id, putting_test_id, pupil_id")
    .eq("session_id", sessionId);
  for (const r of results ?? []) {
    if (r.combine_id != null) {
      await admin
        .from("combines")
        .delete()
        .eq("id", r.combine_id)
        .eq("pupil_id", r.pupil_id);
    }
    if (r.putting_test_id != null) {
      await admin
        .from("putting_tests")
        .delete()
        .eq("id", r.putting_test_id)
        .eq("pupil_id", r.pupil_id);
    }
  }
  const { error } = await admin
    .from("group_sessions")
    .delete()
    .eq("id", sessionId)
    .eq("coach_id", session.userId);
  if (error) {
    fail(`/coach/group-sessions/${sessionId}`, "Could not cancel the session.");
  }
  revalidatePath("/coach/group-sessions");
  revalidatePath("/coach/test-area");
  revalidatePath("/pupil/test-area");
  redirect("/coach/group-sessions");
}
