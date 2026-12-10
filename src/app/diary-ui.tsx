"use client";

import { useMemo, useState } from "react";
import { useFormState } from "react-dom";
import Link from "next/link";
import { endTimeFor, fmtCreditCount, fmtDay, fmtDayLong, fmtTime, parseIsoDay, SLOT_TIMES } from "@/lib/booking";
import {
  bookLesson,
  cancelBooking,
  completeBooking,
  rescheduleBooking,
  type Stage3Result,
} from "@/app/actions-stage3";
import { ActionForm } from "@/app/action-form";
import { SubmitButton } from "@/app/submit-button";
import { SavedNote } from "@/app/saved-note";
import { LessonNoteForm, type BookingRow, type LessonNoteRow } from "@/app/booking-ui";

/**
 * Diary — the Setmore-style agenda view for coaches.
 * Week strip, day-grouped lesson cards, tap a card for the detail
 * sheet (view, mark done, cancel, move, message, lesson note),
 * tap a free slot chip to book into it. Colours come from the
 * package the lesson used (bookings carry package_credit_id):
 * Single Lesson green, 5-Lesson Block gold, Monthly Coaching blue;
 * completed grey, cancelled red.
 */

export type DiaryBooking = BookingRow & { packageName: string | null };

export type DiaryDay = {
  iso: string;
  bookings: DiaryBooking[];
  blocked: { start_time: string; duration_mins?: number; reason: string }[];
  /** Free, bookable slot times — 30-minute cells (only for days inside the 14-day window). */
  free: string[];
  /** Slot times a 60-minute lesson can start at (the following half hour is free too). */
  free60: string[];
};

export type DiaryPupil = {
  id: string;
  full_name: string | null;
  email: string;
  /** Usable credits per pool — 30- and 60-minute credits are separate. */
  creditsLeft30: number;
  creditsLeft60: number;
  packageName: string | null;
};

export type DiaryBookableDay = { iso: string; label: string };

/** One row in a time-ordered day timeline (agenda + Day view). */
type TimelineRow =
  | { kind: "booking"; time: string; booking: DiaryBooking }
  | { kind: "blocked"; time: string; blocked: { start_time: string; duration_mins?: number; reason: string } }
  | { kind: "free"; time: string };

function minutesOf(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** End of a lesson/block starting at `t` lasting `durationMins` minutes. */
function endTime(t: string, durationMins = 60): string {
  return endTimeFor(t, durationMins);
}

/** "Monday, 30 November" (no year, like the Setmore agenda). */
function fmtDayNoYear(iso: string): string {
  const d = parseIsoDay(iso);
  if (!d) return iso;
  return d.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

/** Left-border colour for a booked lesson, by package. */
function packageBar(name: string | null): string {
  if (!name) return "border-l-masters-500";
  if (/5-lesson/i.test(name)) return "border-l-amber-400";
  if (/monthly/i.test(name)) return "border-l-sky-500";
  return "border-l-masters-500";
}

function initialsOf(p: { full_name: string | null; email: string }): string {
  const name = (p.full_name ?? "").trim();
  const parts = name ? name.split(/\s+/) : [p.email.split("@")[0]];
  const first = parts[0]?.[0] ?? "?";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

export default function DiaryView(props: {
  weekLabel: string;
  prevWeekHref: string;
  nextWeekHref: string;
  todayHref: string;
  todayIso: string;
  nowMinutes: number;
  days: DiaryDay[];
  pupils: DiaryPupil[];
  bookableDays: DiaryBookableDay[];
  notes: Record<number, LessonNoteRow>;
}) {
  const { days, pupils, notes, todayIso, nowMinutes } = props;
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [bookSlot, setBookSlot] = useState<{ iso: string; time: string } | null>(null);
  const [showReschedule, setShowReschedule] = useState(false);
  const [view, setView] = useState<"agenda" | "day" | "week">("agenda");
  const [dayIso, setDayIso] = useState(
    days.some((d) => d.iso === todayIso) ? todayIso : (days[0]?.iso ?? todayIso),
  );

  const names = useMemo(() => {
    const m = new Map<string, DiaryPupil>();
    for (const p of pupils) m.set(p.id, p);
    return m;
  }, [pupils]);

  const allBookings = useMemo(() => days.flatMap((d) => d.bookings), [days]);
  const selected = selectedId == null ? null : (allBookings.find((b) => b.id === selectedId) ?? null);
  const selectedPupil = selected ? (names.get(selected.pupil_id) ?? null) : null;
  // The next lesson up — the first booked one that hasn't started.
  const nextId = useMemo(() => {
    for (const b of allBookings) {
      if (b.status !== "booked") continue;
      if (b.lesson_date > todayIso) return b.id;
      if (b.lesson_date === todayIso && minutesOf(b.start_time) >= nowMinutes) return b.id;
    }
    return null;
  }, [allBookings, todayIso, nowMinutes]);

  // Day view — the selected day (falls back to the first day of the
  // week when the stored day is not in this week, e.g. after the
  // week changes), its time-ordered rows, and the "now" position.
  const day = days.find((d) => d.iso === dayIso) ?? days[0];
  const stepDay = (delta: number) => {
    const idx = days.findIndex((d) => d.iso === dayIso);
    const next = days[Math.min(days.length - 1, Math.max(0, idx + delta))];
    if (next) setDayIso(next.iso);
  };
  const dayRows: TimelineRow[] = useMemo(() => {
    if (!day) return [];
    return [
      ...day.bookings.map((b): TimelineRow => ({ kind: "booking", time: b.start_time, booking: b })),
      ...day.blocked.map((bl): TimelineRow => ({ kind: "blocked", time: bl.start_time, blocked: bl })),
      ...day.free.map((t): TimelineRow => ({ kind: "free", time: t })),
    ].sort((a, b) => minutesOf(a.time) - minutesOf(b.time));
  }, [day]);
  const dayNowAt =
    day?.iso === todayIso
      ? dayRows.findIndex((r) => minutesOf(r.time) > nowMinutes)
      : -1;

  const closeSheets = () => {
    setSelectedId(null);
    setBookSlot(null);
    setShowReschedule(false);
  };

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Lessons</h1>
          <p className="text-sm text-slate-500">
            Your week at a glance — tap a lesson to view it, tap a free slot to book. Booking, availability, pricing and receipts are below.
          </p>
        </div>
        <Link href="/coach" className="shrink-0 text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      {/* Agenda / Day / Week switcher. */}
      <div className="flex gap-2" role="group" aria-label="Diary view">
        {(["agenda", "day", "week"] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setView(v)}
            className={`flex-1 rounded-full px-3 py-2 text-sm font-semibold ${
              view === v
                ? "bg-masters-600 text-white"
                : "border border-masters-200 bg-white text-masters-700 hover:bg-masters-50"
            }`}
            aria-pressed={view === v}
          >
            {v === "agenda" ? "Agenda" : v === "day" ? "Day" : "Week"}
          </button>
        ))}
      </div>

      {/* Week navigation + strip (Setmore-style). */}
      <section className="card box-dark space-y-3">
        <div className="flex items-center justify-between gap-2">
          <Link href={props.prevWeekHref} className="rounded-full border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700" aria-label="Previous week">
            ←
          </Link>
          <p className="text-base font-bold text-slate-900">{props.weekLabel}</p>
          <Link href={props.nextWeekHref} className="rounded-full border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700" aria-label="Next week">
            →
          </Link>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center" role="group" aria-label="Days this week">
          {days.map((d) => {
            const date = parseIsoDay(d.iso);
            const isToday = d.iso === todayIso;
            const isSelectedDay = view === "day" && d.iso === dayIso;
            const hasBookings = d.bookings.some((b) => b.status === "booked");
            const cellClass = `rounded-xl border-2 border-[#d7b248] px-1 py-2 ${
              isToday
                ? "bg-masters-600 text-white"
                : isSelectedDay
                  ? "bg-masters-50 text-masters-700 ring-2 ring-masters-600"
                  : "text-slate-700 hover:bg-masters-50"
            }`;
            const inner = (
              <>
                <span className="block text-[11px] font-semibold uppercase">
                  {date?.toLocaleDateString("en-GB", { weekday: "narrow" }) ?? ""}
                </span>
                <span className="block text-lg font-bold leading-6">{date?.getDate() ?? ""}</span>
                <span className={`mx-auto mt-0.5 block h-1.5 w-1.5 rounded-full ${hasBookings ? (isToday ? "bg-gold-bright" : "bg-masters-500") : "bg-transparent"}`} />
              </>
            );
            // Day view: the strip picks the day. Agenda/Week: it jumps to it.
            return view === "day" ? (
              <button
                key={d.iso}
                type="button"
                onClick={() => setDayIso(d.iso)}
                className={cellClass}
                aria-pressed={isSelectedDay}
              >
                {inner}
              </button>
            ) : (
              <a
                key={d.iso}
                href={view === "week" ? `#week-day-${d.iso}` : `#day-${d.iso}`}
                className={cellClass}
              >
                {inner}
              </a>
            );
          })}
        </div>
        <div className="flex justify-center">
          <Link href={props.todayHref} className="text-xs font-semibold text-masters-700 underline">
            Back to today
          </Link>
        </div>
      </section>

      {/* Agenda — one group per day. */}
      {view === "agenda" && days.map((d) => {
        const isToday = d.iso === todayIso;
        const rows = [
          ...d.bookings.map((b) => ({ kind: "booking" as const, time: b.start_time, booking: b })),
          ...d.blocked.map((bl) => ({ kind: "blocked" as const, time: bl.start_time, blocked: bl })),
        ].sort((a, b) => minutesOf(a.time) - minutesOf(b.time));
        // The "now" line goes before the first row that hasn't started yet.
        const nowAt = isToday ? rows.findIndex((r) => minutesOf(r.time) > nowMinutes) : -1;
        return (
          <section key={d.iso} id={`day-${d.iso}`} className="scroll-mt-24 space-y-2">
            <h2 className={`text-sm font-bold ${isToday ? "text-masters-800" : "text-slate-600"}`}>
              {fmtDayNoYear(d.iso)}
              {isToday ? " · Today" : ""}
            </h2>
            {rows.length === 0 ? (
              <p className="rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-500">Nothing booked.</p>
            ) : (
              rows.map((row, i) => (
                <div key={`${row.kind}-${row.time}-${i}`}>
                  {nowAt === i ? <NowLine /> : null}
                  {row.kind === "booking" ? (
                    <BookingCard
                      booking={row.booking}
                      pupil={names.get(row.booking.pupil_id) ?? null}
                      isNext={row.booking.id === nextId}
                      onOpen={() => {
                        setSelectedId(row.booking.id);
                        setShowReschedule(false);
                      }}
                    />
                  ) : (
                    <div className="rounded-2xl border-l-4 border-l-slate-300 bg-slate-50 px-4 py-3">
                      <p className="text-sm font-semibold text-slate-500">
                        Blocked — {fmtTime(row.blocked!.start_time)} to {endTime(row.blocked!.start_time, row.blocked!.duration_mins ?? 60)}
                      </p>
                      {row.blocked!.reason ? (
                        <p className="text-xs text-slate-500">{row.blocked!.reason}</p>
                      ) : null}
                    </div>
                  )}
                </div>
              ))
            )}
            {nowAt === rows.length && rows.length > 0 ? <NowLine /> : null}
            {d.free.length > 0 ? (
              <div className="rounded-2xl border border-dashed border-masters-300 bg-masters-50/50 px-4 py-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-masters-700">
                  Available — tap to book
                </p>
                <div className="flex flex-wrap gap-2">
                  {d.free.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setBookSlot({ iso: d.iso, time: t })}
                      className="slot-free border px-3 py-1.5 text-xs font-semibold"
                    >
                      {fmtTime(t)}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        );
      })}

      {/* Day — one day as an hour-ordered timeline. */}
      {view === "day" && day ? (
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => stepDay(-1)}
              disabled={days[0]?.iso === day.iso}
              className="rounded-full border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 disabled:opacity-40"
              aria-label="Previous day"
            >
              ←
            </button>
            <h2 className="text-base font-bold text-slate-900">
              {fmtDayNoYear(day.iso)}
              {day.iso === todayIso ? " · Today" : ""}
            </h2>
            <button
              type="button"
              onClick={() => stepDay(1)}
              disabled={days[days.length - 1]?.iso === day.iso}
              className="rounded-full border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 disabled:opacity-40"
              aria-label="Next day"
            >
              →
            </button>
          </div>
          {dayRows.length === 0 ? (
            <p className="rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-500">Nothing booked.</p>
          ) : (
            <>
              {dayRows.map((row, i) => (
                <div key={`${row.kind}-${row.time}-${i}`}>
                  {dayNowAt === i ? <NowLine /> : null}
                  {row.kind === "booking" ? (
                    <BookingCard
                      booking={row.booking}
                      pupil={names.get(row.booking.pupil_id) ?? null}
                      isNext={row.booking.id === nextId}
                      onOpen={() => {
                        setSelectedId(row.booking.id);
                        setShowReschedule(false);
                      }}
                    />
                  ) : row.kind === "blocked" ? (
                    <div className="rounded-2xl border-l-4 border-l-slate-300 bg-slate-50 px-4 py-3">
                      <p className="text-sm font-semibold text-slate-500">
                        Blocked — {fmtTime(row.blocked.start_time)} to {endTime(row.blocked.start_time, row.blocked.duration_mins ?? 60)}
                      </p>
                      {row.blocked.reason ? (
                        <p className="text-xs text-slate-500">{row.blocked.reason}</p>
                      ) : null}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setBookSlot({ iso: day.iso, time: row.time })}
                      className="slot-free w-full rounded-2xl border px-4 py-3 text-left"
                    >
                      <span className="text-sm font-semibold">
                        Available · {fmtTime(row.time)} – {endTime(row.time, 30)}
                      </span>
                      <span className="block text-xs opacity-70">Tap to book this slot</span>
                    </button>
                  )}
                </div>
              ))}
              {dayNowAt === dayRows.length ? <NowLine /> : null}
            </>
          )}
        </section>
      ) : null}

      {/* Week — seven compact day columns (stacked on phones). */}
      {view === "week" ? (
        <section className="grid grid-cols-1 gap-3 md:grid-cols-7 md:gap-2">
          {days.map((d) => {
            const date = parseIsoDay(d.iso);
            const isToday = d.iso === todayIso;
            return (
              <div
                key={d.iso}
                id={`week-day-${d.iso}`}
                className={`scroll-mt-24 rounded-2xl border p-3 ${
                  isToday ? "border-masters-500 bg-masters-50/50" : "border-slate-200 bg-white"
                }`}
              >
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  {date?.toLocaleDateString("en-GB", { weekday: "short" }) ?? ""}
                </p>
                <p className="text-lg font-bold leading-6 text-slate-900">{date?.getDate() ?? ""}</p>
                {d.bookings.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-400">
                    {d.free.length > 0
                      ? `${d.free.length} free slot${d.free.length === 1 ? "" : "s"}`
                      : "Nothing booked"}
                  </p>
                ) : (
                  <div className="mt-2 space-y-1.5">
                    {d.bookings.map((b) => {
                      const name =
                        names.get(b.pupil_id)?.full_name ?? names.get(b.pupil_id)?.email ?? "Pupil";
                      const cancelled = b.status === "cancelled";
                      const completed = b.status === "completed";
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => {
                            setSelectedId(b.id);
                            setShowReschedule(false);
                          }}
                          className={`w-full rounded-lg border-l-4 px-2 py-1.5 text-left ${
                            cancelled
                              ? "border-l-red-400 bg-red-50/60"
                              : completed
                                ? "border-l-slate-300 bg-slate-50"
                                : `${packageBar(b.packageName)} bg-white shadow-sm`
                          }`}
                        >
                          {/* Times on their own line (start–end),
                            name below, wrapping — the old single line
                            "10:30am — Name" clipped the end time and
                            the name in the narrow columns. */}
                          <span className="block text-xs font-bold text-slate-900">
                            {fmtTime(b.start_time)} – {endTime(b.start_time, b.duration_mins ?? 60)}
                          </span>
                          <span className={`block break-words text-xs font-semibold text-slate-700 ${cancelled ? "line-through" : ""}`}>
                            {name}
                          </span>
                          <span className="block text-[11px] text-slate-500">
                            {b.packageName ?? "Lesson"}
                            {cancelled ? " · Cancelled" : completed ? " · Done" : ""}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      ) : null}

      {/* Detail sheet — tap a lesson. */}
      {selected && selectedPupil ? (
        <Sheet onClose={closeSheets} title={`${selectedPupil.full_name ?? selectedPupil.email}`}>
          <p className="text-sm text-slate-600">
            {fmtDayLong(selected.lesson_date)} · {fmtTime(selected.start_time)} – {endTime(selected.start_time, selected.duration_mins ?? 60)} ({selected.duration_mins ?? 60} minutes)
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <span className="pill bg-masters-50 text-masters-700">
              {selected.packageName ?? "Lesson"}
            </span>
            <span className="pill bg-slate-100 text-slate-600">
              {selected.duration_mins === 30
                ? `${fmtCreditCount(selectedPupil.creditsLeft30)} 30-minute credits left`
                : `${fmtCreditCount(selectedPupil.creditsLeft60)} 60-minute credits left`}
            </span>
            {selected.status !== "booked" ? (
              <span className={`pill ${selected.status === "cancelled" ? "bg-red-100 text-red-800" : "bg-slate-100 text-slate-600"}`}>
                {selected.status === "cancelled" ? "Cancelled" : "Completed"}
              </span>
            ) : null}
            {selected.id === nextId ? (
              <span className="pill bg-amber-100 text-amber-800">Up next</span>
            ) : null}
          </div>
          {selected.note ? (
            <p className="mt-3 text-sm text-slate-700">
              <span className="font-semibold">Focus:</span> {selected.note}
            </p>
          ) : null}

          {selected.status === "booked" ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <ActionForm action={completeBooking}>
                <input type="hidden" name="booking_id" value={selected.id} />
                <SubmitButton
                  className="rounded-full bg-masters-600 px-4 py-2 text-sm font-semibold text-white hover:bg-masters-700"
                  pendingLabel="Marking done…"
                >
                  Mark done
                </SubmitButton>
              </ActionForm>
              <ActionForm action={cancelBooking}>
                <input type="hidden" name="booking_id" value={selected.id} />
                <SubmitButton
                  className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  pendingLabel="Cancelling…"
                >
                  Cancel
                </SubmitButton>
              </ActionForm>
              <button
                type="button"
                onClick={() => setShowReschedule((v) => !v)}
                className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Move lesson
              </button>
              <Link
                href={`/coach/messages?pupil=${selected.pupil_id}`}
                className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Message
              </Link>
            </div>
          ) : (
            <div className="mt-4">
              <Link
                href={`/coach/messages?pupil=${selected.pupil_id}`}
                className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Message {selectedPupil.full_name ?? "pupil"}
              </Link>
            </div>
          )}

          {showReschedule && selected.status === "booked" ? (
            <ActionForm
              action={rescheduleBooking}
              className="mt-4 space-y-3 rounded-xl border border-slate-200 p-3"
              savedMessage="Lesson moved."
            >
              <input type="hidden" name="booking_id" value={selected.id} />
              <p className="text-sm font-semibold text-slate-900">Move this lesson</p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label" htmlFor="reschedule-date">New date</label>
                  <select
                    id="reschedule-date"
                    name="lesson_date"
                    className="input"
                    defaultValue={
                      props.bookableDays.some((b) => b.iso === selected.lesson_date)
                        ? selected.lesson_date
                        : (props.bookableDays[0]?.iso ?? "")
                    }
                    required
                  >
                    {props.bookableDays.map((b) => (
                      <option key={b.iso} value={b.iso}>{b.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="reschedule-time">New time</label>
                  <select
                    id="reschedule-time"
                    name="start_time"
                    className="input"
                    defaultValue={selected.start_time}
                    required
                  >
                    {SLOT_TIMES.map((t) => (
                      <option key={t} value={t}>{fmtTime(t)}</option>
                    ))}
                  </select>
                </div>
              </div>
              <p className="text-xs text-slate-500">
                The pupil&apos;s credit stays spent — the lesson just moves. It keeps its length ({selected.duration_mins ?? 60} minutes). Up to 14 days ahead.
              </p>
              <SubmitButton className="btn-primary" pendingLabel="Moving…">
                Move lesson
              </SubmitButton>
            </ActionForm>
          ) : null}

          {/* Lesson note — completed lessons, or past lessons never marked done. */}
          {selected.status !== "cancelled" &&
          (selected.status === "completed" || selected.lesson_date < todayIso) ? (
            <div className="mt-4">
              <LessonNoteForm bookingId={selected.id} note={notes[selected.id] ?? null} />
            </div>
          ) : null}
        </Sheet>
      ) : null}

      {/* Book-into-a-free-slot sheet. */}
      {bookSlot ? (
        <Sheet
          onClose={closeSheets}
          title={`Book ${fmtDay(bookSlot.iso)} at ${fmtTime(bookSlot.time)}`}
        >
          {pupils.length === 0 ? (
            <p className="text-sm text-slate-600">
              No pupils yet — share your invite code from the dashboard and they&apos;ll appear here.
            </p>
          ) : (
            <BookSlotForm
              slot={bookSlot}
              pupils={pupils}
              free60={
                days
                  .find((d) => d.iso === bookSlot.iso)
                  ?.free60.includes(bookSlot.time) ?? false
              }
              onDone={closeSheets}
            />
          )}
        </Sheet>
      ) : null}
    </div>
  );
}

/** One lesson card in the agenda — Setmore-style, TPP colours. */
function BookingCard(props: {
  booking: DiaryBooking;
  pupil: DiaryPupil | null;
  isNext: boolean;
  onOpen: () => void;
}) {
  const { booking: b } = props;
  const name = props.pupil?.full_name ?? props.pupil?.email ?? "Pupil";
  const cancelled = b.status === "cancelled";
  const completed = b.status === "completed";
  return (
    <button
      type="button"
      onClick={props.onOpen}
      className={`w-full rounded-2xl border-l-4 px-4 py-3 text-left shadow-sm ${
        cancelled
          ? "border-l-red-400 bg-red-50/60"
          : completed
            ? "border-l-slate-300 bg-slate-50"
            : `${packageBar(b.packageName)} bg-white`
      } ${props.isNext ? "ring-2 ring-gold" : ""}`}
    >
      <p className={`text-base font-bold text-slate-900 ${cancelled ? "line-through" : ""}`}>
        {name}
        {b.packageName ? (
          <span className="ml-2 text-sm font-semibold text-slate-500">{b.packageName}</span>
        ) : null}
      </p>
      <p className="text-sm text-slate-700">
        {fmtTime(b.start_time)} – {endTime(b.start_time, b.duration_mins ?? 60)}
      </p>
      {b.note ? <p className="text-xs text-slate-500">Focus: {b.note}</p> : null}
      <p className="mt-1 text-xs font-semibold">
        {cancelled ? (
          <span className="text-red-700">Cancelled — credit returned</span>
        ) : completed ? (
          <span className="text-slate-500">Completed</span>
        ) : props.isNext ? (
          <span className="text-amber-700">Up next</span>
        ) : (
          <span className="text-masters-700">Booked</span>
        )}
      </p>
    </button>
  );
}

/** The black "now" line, like Setmore's, marking the current time. */
function NowLine() {
  return (
    <div className="flex items-center gap-2 py-1" aria-label="Now">
      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-slate-900" />
      <span className="h-px flex-1 bg-slate-900" />
      <span className="text-[11px] font-bold uppercase tracking-wide text-slate-900">Now</span>
    </div>
  );
}

/** Bottom sheet on phones, centred card on desktop. */
function Sheet(props: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={props.title}>
      <button type="button" aria-label="Close" onClick={props.onClose} className="absolute inset-0 bg-black/40" />
      <div className="relative max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-3xl">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h3 className="font-display text-lg font-bold text-masters-800">{props.title}</h3>
          <button
            type="button"
            onClick={props.onClose}
            className="shrink-0 rounded-full border border-slate-300 px-3 py-1 text-sm font-semibold text-slate-700"
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        {props.children}
      </div>
    </div>
  );
}

/** The book-into-a-free-slot form (uses the shared bookLesson action).
 *  The coach picks the length: 30 minutes uses 1 thirty-minute
 *  credit, 60 minutes 1 sixty-minute credit — separate pools. A
 *  60-minute lesson is only offered when the following half hour is
 *  free too (free60). */
function BookSlotForm(props: {
  slot: { iso: string; time: string };
  pupils: DiaryPupil[];
  free60: boolean;
  onDone: () => void;
}) {
  const [duration, setDuration] = useState(props.free60 ? 60 : 30);
  const [state, action] = useFormState<Stage3Result, FormData>(bookLesson, { ok: false });
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="lesson_date" value={props.slot.iso} />
      <input type="hidden" name="start_time" value={props.slot.time} />
      <input type="hidden" name="duration_mins" value={duration} />
      <div>
        <label className="label" htmlFor="diary-book-pupil">Pupil</label>
        <select id="diary-book-pupil" name="pupil_id" className="input" required>
          {props.pupils.map((p) => (
            <option key={p.id} value={p.id}>
              {(p.full_name ?? p.email)} — {p.creditsLeft60} × 60-min, {p.creditsLeft30} × 30-min left
            </option>
          ))}
        </select>
      </div>
      <fieldset>
        <legend className="label">Lesson length</legend>
        <div className="flex gap-2" role="radiogroup" aria-label="Lesson length">
          <label
            className={`flex-1 cursor-pointer rounded-xl border px-3 py-2 text-sm font-semibold ${
              duration === 30
                ? "border-masters-600 bg-masters-50 text-masters-800"
                : "border-slate-300 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <input
              type="radio"
              name="duration-choice"
              className="sr-only"
              checked={duration === 30}
              onChange={() => setDuration(30)}
            />
            30 minutes
            <span className="block text-xs font-normal text-slate-500">Uses 1 30-minute credit</span>
          </label>
          <label
            className={`flex-1 cursor-pointer rounded-xl border px-3 py-2 text-sm font-semibold ${
              !props.free60
                ? "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400"
                : duration === 60
                  ? "border-masters-600 bg-masters-50 text-masters-800"
                  : "border-slate-300 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <input
              type="radio"
              name="duration-choice"
              className="sr-only"
              checked={duration === 60}
              disabled={!props.free60}
              onChange={() => setDuration(60)}
            />
            60 minutes
            <span className="block text-xs font-normal text-slate-500">
              {props.free60 ? "Uses 1 60-minute credit" : "Not free — next slot taken"}
            </span>
          </label>
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor="diary-book-note">Lesson focus (optional)</label>
        <input id="diary-book-note" name="note" className="input" placeholder="e.g. Work on wedge distance control" />
      </div>
      <p className="text-xs text-slate-500">A 60-minute lesson uses 1 60-minute credit; a 30-minute lesson uses 1 30-minute credit. Cancelling returns the credit to the same pool.</p>
      {state.error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
      ) : null}
      <SavedNote ok={state.ok} message="Lesson booked." />
      {state.ok ? (
        <button
          type="button"
          onClick={props.onDone}
          className="btn-primary w-full"
        >
          Done
        </button>
      ) : (
        <SubmitButton className="btn-primary" pendingLabel="Booking…">
          Book lesson — uses 1 {duration}-minute credit
        </SubmitButton>
      )}
    </form>
  );
}
