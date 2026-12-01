export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import DiaryView, {
  type DiaryBooking,
  type DiaryBookableDay,
  type DiaryDay,
  type DiaryPupil,
} from "@/app/diary-ui";
import type { LessonNoteRow } from "@/app/booking-ui";
import {
  SLOT_TIMES,
  bookingDays,
  creditsLeft,
  creditUsable,
  isoDay,
  mondayOfIso,
  parseIsoDay,
  slotOnByDefault,
  weekDaysFrom,
} from "@/lib/booking";

/**
 * Coach Diary — the Setmore-style agenda view.
 * One week at a time (Mon–Sun, ?week=<monday iso>), day-grouped
 * lesson cards, blocked slots and tappable free slots. Booking
 * itself still goes through the shared bookLesson action (14-day
 * window), so free slots only show as bookable inside that window.
 * No new tables: bookings, package_credits (package name + credits
 * left, via package_credit_id), coach_availability, blocked_slots
 * and lesson_notes.
 */
function safeQuery<T>(
  p: PromiseLike<{ data: T | null }>,
): Promise<{ data: T | null }> {
  return Promise.resolve(p).catch(() => ({ data: null }));
}

function addDaysIso(iso: string, n: number): string {
  const d = parseIsoDay(iso) ?? new Date();
  return isoDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

/** "Nov – Dec 2026" / "December 2026", Setmore-style. */
function weekLabel(days: string[]): string {
  const first = parseIsoDay(days[0]);
  const last = parseIsoDay(days[days.length - 1]);
  if (!first || !last) return "";
  const year = last.getFullYear();
  const firstMonth = first.toLocaleDateString("en-GB", { month: "short" });
  const lastMonth = last.toLocaleDateString("en-GB", { month: "short" });
  if (first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear()) {
    return `${first.toLocaleDateString("en-GB", { month: "long" })} ${year}`;
  }
  return `${firstMonth} – ${lastMonth} ${year}`;
}

export default async function CoachDiaryPage(props: {
  searchParams?: { week?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/bookings");
  const coachId = session.userId;

  const today = new Date();
  const todayIso = isoDay(today);
  const nowMinutes = today.getHours() * 60 + today.getMinutes();
  const monday = mondayOfIso(
    props.searchParams?.week && parseIsoDay(props.searchParams.week)
      ? props.searchParams.week
      : todayIso,
  );
  const days = weekDaysFrom(monday);
  const weekStart = days[0];
  const weekEnd = days[days.length - 1];
  const bookable = bookingDays();
  const bookableSet = new Set(bookable.map((d) => d.iso));
  const bookableDays: DiaryBookableDay[] = bookable.map((d) => ({
    iso: d.iso,
    label: d.label,
  }));

  const supabase = createClient();
  const [pupilsRes, bookingsRes, creditsRes, availRes, blockedRes, notesRes] =
    await Promise.all([
      safeQuery(supabase.from("profiles").select("id, full_name, email").eq("coach_id", coachId).eq("role", "pupil").order("created_at", { ascending: true })),
      safeQuery(
        supabase
          .from("bookings")
          .select("*")
          .eq("coach_id", coachId)
          .gte("lesson_date", weekStart)
          .lte("lesson_date", weekEnd)
          .order("lesson_date", { ascending: true })
          .order("start_time", { ascending: true }),
      ),
      safeQuery(
        supabase
          .from("package_credits")
          .select("*")
          .eq("coach_id", coachId)
          .order("created_at", { ascending: false }),
      ),
      safeQuery(supabase.from("coach_availability").select("weekday, slot_time, is_on").eq("coach_id", coachId)),
      safeQuery(
        supabase
          .from("blocked_slots")
          .select("*")
          .eq("coach_id", coachId)
          .gte("lesson_date", weekStart)
          .lte("lesson_date", weekEnd)
          .order("lesson_date", { ascending: true }),
      ),
      safeQuery(supabase.from("lesson_notes").select("booking_id, covered, practise").eq("coach_id", coachId)),
    ]);

  const pupils = (pupilsRes.data ?? []) as { id: string; full_name: string | null; email: string }[];
  const bookings = (bookingsRes.data ?? []) as (DiaryBooking & { package_credit_id: number | null })[];
  const credits = (creditsRes.data ?? []) as {
    id: number;
    pupil_id: string;
    package_name: string;
    lessons_total: number;
    lessons_used: number;
    expires_at: string | null;
  }[];
  const availRows = (availRes.data ?? []) as { weekday: number; slot_time: string; is_on: boolean }[];
  const blockedSlots = (blockedRes.data ?? []) as {
    id: number;
    lesson_date: string;
    start_time: string;
    reason: string;
  }[];
  const notesByBooking: Record<number, LessonNoteRow> = {};
  for (const n of ((notesRes.data ?? []) as LessonNoteRow[])) {
    notesByBooking[n.booking_id] = n;
  }

  // Package name per booking (via the credit row the booking used),
  // and credits left + current package per pupil.
  const packageByCreditId = new Map(credits.map((c) => [c.id, c.package_name]));
  const diaryPupils: DiaryPupil[] = pupils.map((p) => {
    const rows = credits.filter((c) => c.pupil_id === p.id);
    const left = rows
      .filter((c) => creditUsable(c))
      .reduce((sum, c) => sum + creditsLeft(c), 0);
    return {
      id: p.id,
      full_name: p.full_name,
      email: p.email,
      creditsLeft: left,
      packageName: rows[0]?.package_name ?? null,
    };
  });

  const availByKey = new Map(
    availRows.map((a) => [`${a.weekday}:${a.slot_time}`, a.is_on]),
  );

  const diaryDays: DiaryDay[] = days.map((iso) => {
    const dayBookings: DiaryBooking[] = bookings
      .filter((b) => b.lesson_date === iso)
      .map((b) => ({
        ...b,
        packageName: b.package_credit_id
          ? (packageByCreditId.get(b.package_credit_id) ?? null)
          : null,
      }));
    const dayBlocked = blockedSlots
      .filter((b) => b.lesson_date === iso)
      .map((b) => ({ start_time: b.start_time, reason: b.reason }));
    const bookedToday = new Set(
      dayBookings.filter((b) => b.status === "booked").map((b) => b.start_time),
    );
    const blockedToday = new Set(dayBlocked.map((b) => b.start_time));
    const weekday = (parseIsoDay(iso) ?? new Date()).getDay();
    // Free slots only inside the 14-day booking window — beyond it
    // the shared bookLesson action would refuse the booking anyway.
    const free: string[] = bookableSet.has(iso)
      ? SLOT_TIMES.filter((t) => {
          const availRow = availByKey.get(`${weekday}:${t}`);
          const on = availRow === undefined ? slotOnByDefault(t) : availRow;
          return on && !bookedToday.has(t) && !blockedToday.has(t);
        })
      : [];
    return { iso, bookings: dayBookings, blocked: dayBlocked, free };
  });

  return (
    <DiaryView
      weekLabel={weekLabel(days)}
      prevWeekHref={`/coach/diary?week=${addDaysIso(monday, -7)}`}
      nextWeekHref={`/coach/diary?week=${addDaysIso(monday, 7)}`}
      todayHref={`/coach/diary?week=${mondayOfIso(todayIso)}`}
      todayIso={todayIso}
      nowMinutes={nowMinutes}
      days={diaryDays}
      pupils={diaryPupils}
      bookableDays={bookableDays}
      notes={notesByBooking}
    />
  );
}
