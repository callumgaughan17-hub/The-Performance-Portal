/**
 * Stage 3 — booking shared helpers (server + pages).
 * Stage 6 — slot times: 30-minute lessons alongside 60-minute ones,
 * starting every half hour, 08:00–19:30 (24 slots; the last lesson
 * ends at 20:00). This settles the old diary-hours question in
 * favour of half-hour slots. Separate 30-minute packages — a
 * 30-minute lesson costs 1 thirty-minute credit from its own pool,
 * a 60-minute lesson 1 sixty-minute credit; neither pool spends on
 * the other (the Stage 6 half-credit rule is gone).
 * The old 7-slot set (09:00, 10:30, 12:00, 13:30, 15:00, 16:30,
 * 18:00) is kept only in the database CHECK constraints
 * (supabase/schema-settings.sql, widened by schema-stage6-30min.sql)
 * so existing bookings on those times still validate.
 */

export const SLOT_TIMES = [
  "08:00",
  "08:30",
  "09:00",
  "09:30",
  "10:00",
  "10:30",
  "11:00",
  "11:30",
  "12:00",
  "12:30",
  "13:00",
  "13:30",
  "14:00",
  "14:30",
  "15:00",
  "15:30",
  "16:00",
  "16:30",
  "17:00",
  "17:30",
  "18:00",
  "18:30",
  "19:00",
  "19:30",
] as const;

/** Lesson lengths on offer, in minutes. */
export const SLOT_DURATIONS = [30, 60] as const;

/** Lessons must end by 20:00 — the last 60-minute start is 19:00,
 *  the last 30-minute start is 19:30. */
export const DAY_END_MINUTES = 20 * 60;

/**
 * The hourly slots that were offered under the old 7-slot set, and
 * so stay ON by default: a coach with no coach_availability row
 * for one of these is treated as offering it. Every other slot —
 * including all half-hour starts — starts OFF (supabase/
 * schema-settings.sql seeds is_on=false rows for existing coaches)
 * until the coach switches them on in Settings — see
 * slotOnByDefault().
 */
export const DEFAULT_ON_SLOTS = ["09:00", "12:00", "15:00", "18:00"] as const;

/** True when a slot is offered by default (no availability row). */
export function slotOnByDefault(slot: string): boolean {
  return (DEFAULT_ON_SLOTS as readonly string[]).includes(slot);
}

export type SlotTime = (typeof SLOT_TIMES)[number];

export const BOOKING_WINDOW_DAYS = 14;

/** "2026-11-28" in local time (avoids UTC-day shifts). */
export function isoDay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Parse a YYYY-MM-DD date back to a local Date, or null. */
export function parseIsoDay(s: string | null | undefined): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  if (
    date.getFullYear() !== y ||
    date.getMonth() !== m - 1 ||
    date.getDate() !== d
  ) {
    return null;
  }
  return date;
}

/** The 14 bookable days starting today. */
export function bookingDays(): { iso: string; label: string; weekday: number }[] {
  const days: { iso: string; label: string; weekday: number }[] = [];
  const today = new Date();
  for (let i = 0; i < BOOKING_WINDOW_DAYS; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    days.push({
      iso: isoDay(d),
      label: d.toLocaleDateString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
      }),
      weekday: d.getDay(), // 0 = Sunday … 6 = Saturday
    });
  }
  return days;
}

/** Monday of the week containing the given ISO day ("2026-11-30"). */
export function mondayOfIso(iso: string): string {
  const d = parseIsoDay(iso) ?? new Date();
  const dow = d.getDay(); // 0 = Sunday
  const monday = new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() - ((dow + 6) % 7),
  );
  return isoDay(monday);
}

/** The 7 ISO days (Mon–Sun) of the week starting on the given Monday. */
export function weekDaysFrom(mondayIso: string): string[] {
  const start = parseIsoDay(mondayIso) ?? new Date();
  const days: string[] = [];
  for (let i = 0; i < 7; i++) {
    days.push(
      isoDay(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)),
    );
  }
  return days;
}

/** "2026-11-28" -> "Sat 28 Nov" (en-GB). A full ISO timestamp
 *  ("2026-12-29T11:21:49+00:00") is read as its date part — the
 *  subscription period end is stored that way, and it used to
 *  render raw because the strict day parser rejected it. */
export function fmtDay(iso: string): string {
  const d = parseIsoDay(typeof iso === "string" ? iso.slice(0, 10) : iso);
  if (!d) return iso;
  return d.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/** "2026-11-28" -> "Saturday 28 November 2026". Also accepts a
 *  full ISO timestamp (see fmtDay). */
export function fmtDayLong(iso: string): string {
  const d = parseIsoDay(typeof iso === "string" ? iso.slice(0, 10) : iso);
  if (!d) return iso;
  return d.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** "2026-12-29T11:21:49+00:00" -> "29 Dec 2026" (en-GB). For
 *  plan and trial end dates, where the year matters — a bare
 *  "2026-12-29" or a raw timestamp reads as machine output. */
export function fmtDayYear(iso: string): string {
  const d = parseIsoDay(typeof iso === "string" ? iso.slice(0, 10) : iso);
  if (!d) return iso;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** "09:00" -> "9:00am". */
export function fmtTime(t: string): string {
  const [h, m] = t.split(":").map(Number);
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
}

/**
 * True when a lesson slot has already started. Only meaningful
 * for the selected day being today — any other day is never past.
 * Server local time, the same clock the rest of the app uses for
 * "today" (isoDay). A slot starting exactly now counts as past:
 * a lesson cannot start in the past.
 */
export function slotHasPassed(selectedIso: string, time: string, now = new Date()): boolean {
  if (selectedIso !== isoDay(now)) return false;
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m <= now.getHours() * 60 + now.getMinutes();
}

/** pence -> "£45.00". */
export function fmtPence(pence: number): string {
  return `£${(pence / 100).toFixed(2)}`;
}

/** Receipt codes look like TPP-1234-ABCDEF. */
export function newReceiptCode(): string {
  const digits = String(Math.floor(1000 + Math.random() * 9000));
  const letters = Array.from({ length: 6 }, () =>
    "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".charAt(
      Math.floor(Math.random() * 31),
    ),
  ).join("");
  return `TPP-${digits}-${letters}`;
}

/** Credits left on a package_credits row. */
export function creditsLeft(row: {
  lessons_total: number;
  lessons_used: number;
}): number {
  return Math.max(0, row.lessons_total - row.lessons_used);
}

/** True when a credit row can still be used for a new booking. */
export function creditUsable(row: {
  lessons_total: number;
  lessons_used: number;
  expires_at: string | null;
}): boolean {
  if (creditsLeft(row) <= 0) return false;
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
    return false;
  }
  return true;
}

/** "HH:MM" -> minutes since midnight. */
export function minutesOfTime(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** "09:00" + 30 -> "09:30"; "19:30" + 30 -> "20:00". */
export function timeAfterMinutes(t: string, mins: number): string {
  const total = (minutesOfTime(t) + mins) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** End time of a lesson starting at `t` lasting `durationMins`. */
export function endTimeFor(t: string, durationMins: number): string {
  return fmtTime(timeAfterMinutes(t, durationMins));
}

/** True when the half-open intervals [aStart, aStart+aDur) and
 *  [bStart, bStart+bDur) overlap — the overlap rule for mixed
 *  30/60-minute lessons and blocked slots. */
export function intervalsOverlap(
  aStart: string,
  aDur: number,
  bStart: string,
  bDur: number,
): boolean {
  const a0 = minutesOfTime(aStart);
  const b0 = minutesOfTime(bStart);
  return a0 < b0 + bDur && b0 < a0 + aDur;
}

/** "30-minute" / "60-minute" — the lesson length for a package or credit pool. */
export function fmtLessonDuration(durationMins: number): string {
  return `${durationMins}-minute`;
}

/** Usable credits left in one pool (30- or 60-minute) across a
 *  pupil's credit rows with one coach. Rows written before the
 *  separate pools existed have no duration_mins and are 60-minute. */
export function poolCreditsLeft(
  rows: {
    lessons_total: number;
    lessons_used: number;
    expires_at: string | null;
    duration_mins?: number | null;
  }[],
  durationMins: number,
): number {
  return rows
    .filter(
      (c) => (c.duration_mins ?? 60) === durationMins && creditUsable(c),
    )
    .reduce((sum, c) => sum + creditsLeft(c), 0);
}

/** 2 -> "2", 2.5 -> "2½", 0.5 -> "½", 0 -> "0". */
export function fmtCredits(n: number): string {
  const halves = Math.round(n * 2);
  const whole = Math.floor(halves / 2);
  const half = halves % 2 === 1;
  if (halves === 0) return "0";
  if (whole === 0) return "½";
  return half ? `${whole}½` : `${whole}`;
}

/** "½ credit" / "1 credit" / "2 credits" / "0 credits". */
export function fmtCreditCount(n: number): string {
  if (Math.round(n * 2) === 1) return "½ credit";
  return `${fmtCredits(n)} credit${n === 1 ? "" : "s"}`;
}

export type SlotOption = {
  time: string;
  /** A 30-minute lesson starting at this slot. */
  disabled: boolean;
  label: string;
  /** A 60-minute lesson starting at this slot. */
  disabled60: boolean;
  label60: string;
};

/**
 * Per-slot states for a booking form, precomputed server-side so
 * the client form needs no booking helpers of its own. A slot is
 * bookable for a duration when: the coach offers that start time,
 * it has not started, no booked lesson overlaps the lesson's
 * interval, and no blocked slot overlaps it. A 60-minute lesson
 * also needs the second half-hour free and must end by 20:00.
 * Availability is about starts only — a 60-minute lesson at 10:00
 * does not need the 10:30 start to be switched on.
 */
export function computeSlotOptions(input: {
  selectedIso: string;
  /** slot_time -> is_on for the selected day's weekday; missing = default. */
  avail: Map<string, boolean>;
  /** Booked lessons on the selected day (any duration). */
  booked: { start_time: string; duration_mins?: number }[];
  /** Blocked cells on the selected day (each with its length). */
  blocked: { start_time: string; duration_mins?: number }[];
  now?: Date;
}): SlotOption[] {
  const { selectedIso, avail, booked, blocked, now } = input;
  return SLOT_TIMES.map((t) => {
    const availRow = avail.get(t);
    const on = availRow === undefined ? slotOnByDefault(t) : availRow;
    const past = slotHasPassed(selectedIso, t, now);
    const booked30 = booked.some((b) =>
      intervalsOverlap(t, 30, b.start_time, b.duration_mins ?? 60),
    );
    const blocked30 = blocked.some((bl) =>
      intervalsOverlap(t, 30, bl.start_time, bl.duration_mins ?? 30),
    );
    const covered30 = booked30 || blocked30;
    const covered60 =
      booked.some((b) =>
        intervalsOverlap(t, 60, b.start_time, b.duration_mins ?? 60),
      ) ||
      blocked.some((bl) =>
        intervalsOverlap(t, 60, bl.start_time, bl.duration_mins ?? 30),
      );
    const endsByClose = minutesOfTime(t) + 60 <= DAY_END_MINUTES;
    return {
      time: t,
      disabled: !on || past || covered30,
      label: booked30
        ? "Booked"
        : blocked30
          ? "Blocked"
          : past
            ? "Past"
            : !on
              ? "Not offered"
              : fmtTime(t),
      disabled60: !on || past || covered60 || !endsByClose,
      label60: booked30
        ? "Booked"
        : blocked30
          ? "Blocked"
          : past
            ? "Past"
            : !on
              ? "Not offered"
              : !endsByClose
                ? "Too late"
                : covered60
                  ? "30 min only"
                  : fmtTime(t),
    };
  });
}
