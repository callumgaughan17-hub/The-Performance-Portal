/**
 * Stage 3 — booking shared helpers (server + pages).
 * Slot times and the 14-day picker come from the Muse prototype:
 * 60-minute lessons at 09:00, 10:30, 12:00, 13:30, 15:00, 16:30, 18:00.
 */

export const SLOT_TIMES = [
  "09:00",
  "10:30",
  "12:00",
  "13:30",
  "15:00",
  "16:30",
  "18:00",
] as const;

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

/** "2026-11-28" -> "Sat 28 Nov" (en-GB). */
export function fmtDay(iso: string): string {
  const d = parseIsoDay(iso);
  if (!d) return iso;
  return d.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/** "2026-11-28" -> "Saturday 28 November 2026". */
export function fmtDayLong(iso: string): string {
  const d = parseIsoDay(iso);
  if (!d) return iso;
  return d.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** "09:00" -> "9:00am". */
export function fmtTime(t: string): string {
  const [h, m] = t.split(":").map(Number);
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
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
