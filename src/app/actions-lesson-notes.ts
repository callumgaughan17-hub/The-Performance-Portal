"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { fmtDay, fmtTime, isoDay } from "@/lib/booking";
import { createNotification } from "@/lib/notify";
import { COACH_FROZEN_MESSAGE, coachCanWrite } from "@/lib/coach-billing";

/**
 * Lesson Notes — the coach's debrief after a lesson (what was
 * worked on, what to practise), which the pupil can re-read from
 * their Bookings page. One note per booking: saving again edits
 * the same note.
 *
 * Every action here returns a result object instead of throwing,
 * so a validation failure shows inline on the page (via
 * useFormState) instead of crashing it with Next.js
 * "Application error" (Stage 11 pattern).
 */
export type LessonNoteResult = {
  ok: boolean;
  error?: string;
};

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function num(fd: FormData, key: string, fallback = 0): number {
  const v = Number(fd.get(key));
  return Number.isFinite(v) ? v : fallback;
}

/** Race a database call against a shared deadline so a hung call
 * fails fast with a plain error instead of hanging until the
 * serverless function is killed — the form then just sits on
 * "Saving…" forever with no message (the CSV Combine save in
 * Stage 10 testing). Database work here normally takes under 2 s,
 * so a 10 s shared budget per save is generous; a call that
 * misses it was not going to answer. (Same helper as
 * src/app/actions-stage2.ts.) */
async function withDbTimeout<T>(p: PromiseLike<T>, deadline: number, what: string): Promise<T> {
  const ms = Math.max(0, deadline - Date.now());
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                `Timed out ${what} — the database did not answer. Check your connection and try again.`,
              ),
            ),
          ms,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** The signed-in coach, or null when not signed in as a coach. */
async function requireCoach() {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") return null;
  return session;
}

const MAX_NOTE_CHARS = 2000;

/**
 * Coach saves (or edits) the debrief for one lesson. The lesson
 * must be the coach's own, with one of their pupils, and must have
 * happened: status 'completed', or a past date even if it was
 * never marked done. A future or cancelled lesson gets a plain
 * error, not a note. The pupil is notified (best-effort — a
 * notification failure never breaks the save).
 */
export async function saveLessonNote(
  _prev: LessonNoteResult,
  fd: FormData,
): Promise<LessonNoteResult> {
  const session = await requireCoach();
  if (!session) {
    return {
      ok: false,
      error: "Only coaches can do that. Sign in as a coach first.",
    };
  }
  // Coach billing — a frozen coach cannot write lesson notes.
  if (!(await coachCanWrite(createAdminClient(), session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  const bookingId = num(fd, "booking_id");
  const covered = str(fd, "covered").slice(0, MAX_NOTE_CHARS);
  const practise = str(fd, "practise").slice(0, MAX_NOTE_CHARS);
  if (!bookingId) {
    return { ok: false, error: "Pick a lesson to write a note for." };
  }
  if (!covered && !practise) {
    return {
      ok: false,
      error: "Write something first — what you worked on, or what to practise.",
    };
  }

  // 10 s for all database work in this save — see withDbTimeout.
  const deadline = Date.now() + 10_000;
  const admin = createAdminClient();
  let booking: {
    id: number;
    pupil_id: string;
    coach_id: string;
    lesson_date: string;
    start_time: string;
    status: string;
  } | null;
  try {
    const { data } = await withDbTimeout(
      // Promise.resolve turns the Supabase query builder (a
      // thenable, not a Promise) into a real Promise so the
      // result type is inferred instead of unknown.
      Promise.resolve(admin.from("bookings").select("id, pupil_id, coach_id, lesson_date, start_time, status").eq("id", bookingId).single()),
      deadline,
      "finding that lesson",
    );
    booking = (data ?? null) as typeof booking;
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Could not find that lesson. Try again.",
    };
  }
  if (!booking || booking.coach_id !== session.userId) {
    return { ok: false, error: "That lesson is not one of yours." };
  }
  const todayIso = isoDay(new Date());
  const happened =
    booking.status === "completed" || booking.lesson_date < todayIso;
  if (!happened) {
    return {
      ok: false,
      error:
        booking.status === "cancelled"
          ? "That lesson was cancelled — there is no note to write."
          : "That lesson has not happened yet — write the note after it.",
    };
  }

  try {
    const { error } = await withDbTimeout(
      // Promise.resolve turns the Supabase query builder (a
      // thenable, not a Promise) into a real Promise so the
      // result type is inferred instead of unknown.
      Promise.resolve(admin.from("lesson_notes").upsert(
        {
          booking_id: bookingId,
          coach_id: session.userId,
          pupil_id: booking.pupil_id,
          covered,
          practise,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "booking_id" },
      )),
      deadline,
      "saving the lesson note",
    );
    if (error) return { ok: false, error: error.message };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Could not save the lesson note. Try again.",
    };
  }

  // Best-effort pupil notification — never breaks the save.
  try {
    const when = `${fmtDay(booking.lesson_date)} at ${fmtTime(booking.start_time)}`;
    await createNotification({
      coachId: session.userId,
      pupilId: booking.pupil_id,
      recipientRole: "pupil",
      kind: "lesson_note",
      title: `Lesson note — ${when}`,
      body:
        `Your coach wrote up your lesson on ${when}.` +
        (practise ? ` To practise before next time: ${practise}` : "") +
        ` Read the full note from Bookings.`,
      bookingId,
    });
  } catch (e) {
    console.error("lesson_note notification failed:", e instanceof Error ? e.message : e);
  }

  revalidatePath("/coach/diary");
  revalidatePath("/pupil/bookings");
  return { ok: true };
}
