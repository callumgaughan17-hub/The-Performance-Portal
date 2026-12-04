import { redirect } from "next/navigation";

/**
 * /coach/bookings no longer exists as a page — Bookings merged into
 * the Diary at /coach/diary ("Lessons"). This page only redirects
 * there, preserving every query param (notably ?date= from the
 * DayPicker, so a bookmarked /coach/bookings?date=… still lands on
 * the right day in the "Book a lesson" box).
 */
export default function CoachBookingsRedirect(props: {
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(props.searchParams ?? {})) {
    if (Array.isArray(value)) {
      for (const v of value) params.append(key, v);
    } else if (value !== undefined) {
      params.append(key, value);
    }
  }
  const qs = params.toString();
  redirect(qs ? `/coach/diary?${qs}` : "/coach/diary");
}
