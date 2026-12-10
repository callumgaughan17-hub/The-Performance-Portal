/**
 * Stage 3 — shared booking UI (server components).
 * Day chips for the 14-day picker and the upcoming/history lists,
 * used by both /coach/diary and /pupil/bookings. Styled with the
 * hosted .card / .btn / .badge classes, Masters green + pink azalea.
 */
import Link from "next/link";
import { fmtDay, fmtTime } from "@/lib/booking";
import { cancelBooking, completeBooking } from "@/app/actions-stage3";
import { saveLessonNote } from "@/app/actions-lesson-notes";
import { ActionForm } from "@/app/action-form";
import { SubmitButton } from "@/app/submit-button";
import EmptyState from "@/app/empty-state";

export type BookingRow = {
  id: number;
  pupil_id: string;
  coach_id: string;
  lesson_date: string;
  start_time: string;
  /** Lesson length in minutes (30 or 60; older rows are 60). */
  duration_mins?: number | null;
  status: string;
  note: string;
  created_at: string;
};

/** One lesson note, keyed by booking in the lists below. */
export type LessonNoteRow = {
  booking_id: number;
  covered: string;
  practise: string;
};

/** Coach's debrief form for one lesson — shown under completed (or
 * past) bookings on /coach/diary, and in the diary detail sheet.
 * Prefilled when a note already exists; saving again edits the same
 * note. */
export function LessonNoteForm(props: { bookingId: number; note: LessonNoteRow | null }) {
  return (
    <ActionForm
      action={saveLessonNote}
      className="mt-2 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
      savedMessage="Lesson note saved."
    >
      <input type="hidden" name="booking_id" value={props.bookingId} />
      <div>
        <label className="label" htmlFor={`covered-${props.bookingId}`}>
          What we worked on
        </label>
        <textarea
          id={`covered-${props.bookingId}`}
          name="covered"
          rows={2}
          defaultValue={props.note?.covered ?? ""}
          className="input"
          placeholder="e.g. Grip and takeaway — keeping the clubface square"
        />
      </div>
      <div>
        <label className="label" htmlFor={`practise-${props.bookingId}`}>
          What to practise
        </label>
        <textarea
          id={`practise-${props.bookingId}`}
          name="practise"
          rows={2}
          defaultValue={props.note?.practise ?? ""}
          className="input"
          placeholder="e.g. 10 minutes of the gate drill before your next round"
        />
      </div>
      <SubmitButton className="btn-secondary" pendingLabel="Saving note…">
        {props.note ? "Save changes" : "Save lesson note"}
      </SubmitButton>
    </ActionForm>
  );
}

/** The pupil's read-only view of a lesson note, on /pupil/bookings. */
function LessonNoteView(props: { note: LessonNoteRow }) {
  const { note } = props;
  return (
    <div className="mt-2 space-y-1 rounded-xl border border-masters-200 bg-masters-50 p-3">
      <p className="text-xs font-bold uppercase tracking-wide text-masters-700">
        Lesson note from your coach
      </p>
      {note.covered ? (
        <div>
          <p className="text-xs font-semibold text-slate-500">What we worked on</p>
          <p className="text-sm text-slate-700">{note.covered}</p>
        </div>
      ) : null}
      {note.practise ? (
        <div>
          <p className="text-xs font-semibold text-slate-500">What to practise</p>
          <p className="text-sm text-slate-700">{note.practise}</p>
        </div>
      ) : null}
    </div>
  );
}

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
                ? "rounded-full border border-gold bg-masters-600 px-3 py-1.5 text-xs font-semibold text-gold"
                : "rounded-full border border-gold bg-white px-3 py-1.5 text-xs font-semibold text-gold hover:bg-masters-50"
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
  /** The lesson note for this booking, when one was loaded. */
  note?: LessonNoteRow | null;
  /** "coach" shows the debrief form on lessons that happened;
   * "pupil" shows the note read-only. Undefined shows neither. */
  noteMode?: "coach" | "pupil";
  todayIso: string;
}) {
  const { booking: b } = props;
  // A note belongs to a lesson that happened: completed, or a past
  // date even if it was never marked done. Never on a cancelled
  // or future lesson.
  const noteApplies =
    b.status !== "cancelled" &&
    (b.status === "completed" || b.lesson_date < props.todayIso);
  return (
    <li className="py-2">
      <div className="flex items-start justify-between gap-3">
      <div>
        <p className="text-sm font-semibold text-slate-900">
          {fmtDay(b.lesson_date)} at {fmtTime(b.start_time)}
          {props.name ? ` — ${props.name}` : ""}
        </p>
        <p className="text-xs text-slate-500">
          {b.duration_mins ?? 60} minutes
          {b.note ? ` · Focus: ${b.note}` : ""}
        </p>
        {b.status !== "booked" ? (
          <p className="mt-0.5 text-xs font-semibold text-slate-500">
            {b.status === "cancelled" ? "Cancelled — credit returned" : "Completed"}
          </p>
        ) : // A booked lesson whose date has passed was never marked
        // done — it is not upcoming, and it is not completed
        // either. Say so instead of leaving it with no status.
        b.lesson_date < props.todayIso ? (
          <p className="mt-0.5 text-xs font-semibold text-amber-700">Past — not marked done</p>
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
      </div>
      {props.noteMode === "coach" && noteApplies ? (
        <LessonNoteForm bookingId={b.id} note={props.note ?? null} />
      ) : null}
      {props.noteMode === "pupil" && props.note ? (
        <LessonNoteView note={props.note} />
      ) : null}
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
  /** Lesson notes keyed by booking id, when loaded. */
  notes?: Record<number, LessonNoteRow>;
  /** "coach" shows the debrief form; "pupil" shows notes read-only. */
  noteMode?: "coach" | "pupil";
  /** Inside a SettingsSection the box is the card and the heading,
      so each list renders bare (no .card wrapper, no own heading).
      Default off — every other caller keeps the cards. */
  bare?: boolean;
  /** Render only one of the two lists (the pupil page puts each in
      its own box). Default renders both, as before. */
  only?: "upcoming" | "history";
}) {
  const upcoming = props.bookings.filter(
    (b) => b.status === "booked" && b.lesson_date >= props.todayIso,
  );
  const history = props.bookings.filter(
    (b) => !(b.status === "booked" && b.lesson_date >= props.todayIso),
  );
  const bare = props.bare ?? false;
  return (
    <div className="space-y-5">
      {props.only === "history" ? null : (
      <section className={bare ? "space-y-2" : "card box-dark space-y-2"}>
        {bare ? null : (
          <h2 className="font-semibold text-masters-800">
            Upcoming lessons ({upcoming.length})
          </h2>
        )}
        {!upcoming.length ? (
          <EmptyState
            title="No lessons booked yet"
            ctaHref={props.canComplete ? "/coach#invite" : "/pupil/bookings#buy-package"}
            ctaLabel={props.canComplete ? "Invite a pupil" : "Buy a package"}
          >
            {props.canComplete
              ? "Pick a day and a slot above to book a lesson — or invite a pupil first."
              : "Pick a day and a slot above to book your first lesson."}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-slate-100">
            {upcoming.map((b) => (
              <BookingItem
                key={b.id}
                booking={b}
                name={props.showNames ? (props.names[b.pupil_id] ?? null) : null}
                canCancel
                canComplete={props.canComplete}
                note={props.notes?.[b.id] ?? null}
                noteMode={props.noteMode}
                todayIso={props.todayIso}
              />
            ))}
          </ul>
        )}
      </section>
      )}
      {props.only === "upcoming" ? null : history.length ? (
        <section className={bare ? "space-y-2" : "card box-dark space-y-2"}>
          {bare ? null : (
            <h2 className="font-semibold text-masters-800">History</h2>
          )}
          <ul className="divide-y divide-slate-100">
            {history.map((b) => (
              <BookingItem
                key={b.id}
                booking={b}
                name={props.showNames ? (props.names[b.pupil_id] ?? null) : null}
                canCancel={false}
                canComplete={false}
                note={props.notes?.[b.id] ?? null}
                noteMode={props.noteMode}
                todayIso={props.todayIso}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
