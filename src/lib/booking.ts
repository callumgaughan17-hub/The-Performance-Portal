/**
 * Stage 3 — booking shared helpers (server + pages).
 * Slot times: 60-minute lessons on the hour, 08:00–19:00 starts
 * (12 slots; the last lesson ends at 20:00). The old 7-slot set
 * (09:00, 10:30, 12:00, 13:30, 15:00, 16:30, 18:00) is kept only
 * in the database CHECK constraints (supabase/schema-settings.sql)
 * so existing bookings on those times still validate — the app
 * itself only ever offers the 12 hourly starts.
 */

export const SLOT_TIMES = [
  "08:00",
  "09:00",
  "10:00",
  "11:00",
  "12:00",
  "13:00",
  "14:00",
  "15:00",
  "16:00",
  "17:00",
  "18:00",
  "19:00",
] as const;

/**
 * The hourly slots that were offered under the old 7-slot set, and
 * so stay ON by default: a coach with no coach_availability row
 * for one of these is treated as offering it. The other 8 hourly
 * slots start OFF (supabase/schema-settings.sql seeds is_on=false
 * rows for existing coaches) until the coach switches them on in
 * Settings — see slotOnByDefault().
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
