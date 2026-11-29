/**
 * Stage 3 — shared booking UI (server components).
 * Day chips for the 14-day picker and the upcoming/history lists,
 * used by both /coach/bookings and /pupil/bookings. Styled with the
 * hosted .card / .btn / .badge classes, Masters green + pink azalea.
 */
import Link from "next/link";
import { fmtDay, fmtTime } from "@/lib/booking";
import { cancelBooking, completeBooking } from "@/app/actions-stage3";
import { ActionForm } from "@/app/action-form";
import { SubmitButton } from "@/app/submit-button";

export type BookingRow = {
  id: number;
  pupil_id: string;
  coach_id: string;
  lesson_date: string;
  start_time: string;
  status: string;
  note: string;
  created_at: string;
};

/** 14 day chips — the selected day is highlighted, the rest are links. */
export function DayPicker(props: {
  hrefBase: string;
  days: { iso: string; label: string }[];
  selected: string;
  extraParams?: Record<string, string>;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Pick a day">
      {props.days.map((d) => {
        const params = new URLSearchParams({
          date: d.iso,
          ...(props.extraParams ?? {}),
        });
        const active = d.iso === props.selected;
        return (
          <Link
            key={d.iso}
            href={`${props.hrefBase}?${params.toString()}`}
            className={
              active
                ? "rounded-full bg-masters-600 px-3 py-1.5 text-xs font-semibold text-white"
                : "rounded-full border border-masters-200 bg-white px-3 py-1.5 text-xs font-semibold text-masters-700 hover:bg-masters-50"
            }
            aria-current={active ? "date" : undefined}
          >
            {d.label}
          </Link>
        );
      })}
    </div>
  );
}

function BookingItem(props: {
  booking: BookingRow;
  name: string | null;
  canCancel: boolean;
  canComplete: boolean;
}) {
  const { booking: b } = props;
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <div>
        <p className="text-sm font-semibold text-slate-900">
          {fmtDay(b.lesson_date)} at {fmtTime(b.start_time)}
          {props.name ? ` — ${props.name}` : ""}
        </p>
        <p className="text-xs text-slate-500">
          60 minutes
          {b.note ? ` · Focus: ${b.note}` : ""}
        </p>
        {b.status !== "booked" ? (
          <p className="mt-0.5 text-xs font-semibold text-slate-500">
            {b.status === "cancelled" ? "Cancelled — credit returned" : "Completed"}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 gap-2">
        {props.canComplete && b.status === "booked" ? (
          <ActionForm action={completeBooking}>
            <input type="hidden" name="booking_id" value={b.id} />
            <SubmitButton
              className="rounded-full bg-masters-600 px-3 py-1 text-xs font-semibold text-white hover:bg-masters-700"
              pendingLabel="Marking done…"
            >
              Mark done
            </SubmitButton>
          </ActionForm>
        ) : null}
        {props.canCancel && b.status === "booked" ? (
          <ActionForm action={cancelBooking}>
            <input type="hidden" name="booking_id" value={b.id} />
            <SubmitButton
              className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              pendingLabel="Cancelling…"
            >
              Cancel
            </SubmitButton>
          </ActionForm>
        ) : null}
      </div>
    </li>
  );
}

/** Upcoming (booked, today onwards) + history (past / cancelled / done). */
export function BookingLists(props: {
  bookings: BookingRow[];
  names: Record<string, string>;
  showNames: boolean;
  canComplete: boolean;
  todayIso: string;
}) {
  const upcoming = props.bookings.filter(
    (b) => b.status === "booked" && b.lesson_date >= props.todayIso,
  );
  const history = props.bookings.filter(
    (b) => !(b.status === "booked" && b.lesson_date >= props.todayIso),
  );
  return (
    <div className="space-y-5">
      <section className="card space-y-2">
        <h2 className="font-semibold text-masters-800">
          Upcoming lessons ({upcoming.length})
        </h2>
        {!upcoming.length ? (
          <p className="text-sm text-slate-500">
            Nothing booked yet — pick a day and a slot above.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {upcoming.map((b) => (
              <BookingItem
                key={b.id}
                booking={b}
                name={props.showNames ? (props.names[b.pupil_id] ?? null) : null}
                canCancel
                canComplete={props.canComplete}
              />
            ))}
          </ul>
        )}
      </section>
      {history.length ? (
        <section className="card space-y-2">
          <h2 className="font-semibold text-masters-800">History</h2>
          <ul className="divide-y divide-slate-100">
            {history.map((b) => (
              <BookingItem
                key={b.id}
                booking={b}
                name={props.showNames ? (props.names[b.pupil_id] ?? null) : null}
                canCancel={false}
                canComplete={false}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
