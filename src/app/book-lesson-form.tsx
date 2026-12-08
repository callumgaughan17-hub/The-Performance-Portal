"use client";

import { useFormState } from "react-dom";
import { bookLesson, type Stage3Result } from "@/app/actions-stage3";
import { SavedNote } from "@/app/saved-note";
import { SubmitButton } from "@/app/submit-button";

/**
 * One bookable slot, precomputed server-side (label already says
 * "Booked" / "Blocked" / "Not offered" or the formatted time) so
 * this client component needs no booking helpers of its own.
 * Slot button styling lives in globals.css (.slot-free): free
 * slots are full gold buttons, selected is dark green with gold
 * text — plain CSS classes, because .box-dark remapping would
 * rewrite Tailwind colours here.
 */
export type BookableSlot = {
  time: string;
  label: string;
  disabled: boolean;
};

/**
 * Book a lesson — shared by /pupil/bookings and /coach/diary
 * (Stage 11). useFormState so a clash, a validation failure or no
 * credits shows inline instead of crashing the page with Next.js
 * "Application error", and a success shows a persistent SavedNote.
 * The DayPicker lives outside this form (in the page) — it is just
 * links, and the chosen day arrives here as a hidden input. It is
 * passed in as children so it keeps its place in the form.
 */
export function BookLessonForm(props: {
  /** Coach side only: which pupil the lesson is for. */
  pupils?: { id: string; full_name: string | null; email: string }[];
  selected: string;
  /** e.g. "Fri 4 Dec" — formatted server-side. */
  selectedLabel: string;
  slots: BookableSlot[];
  /** Pupil side only: booking is disabled at 0 until a package is bought. */
  totalLeft?: number;
  children?: React.ReactNode;
  /** Inside a SettingsSection the box is the card and the heading,
      so the form renders bare (no .card wrapper, no own heading).
      Default off — every other caller keeps the card. */
  bare?: boolean;
}) {
  const [state, action] = useFormState<Stage3Result, FormData>(bookLesson, {
    ok: false,
  });
  const noCredits = props.totalLeft != null && props.totalLeft <= 0;
  return (
    <form action={action} className={props.bare ? "space-y-4" : "card space-y-4"}>
      {props.bare ? null : (
        <h2 className="font-display text-xl text-masters-800">Book a lesson</h2>
      )}
      {props.pupils ? (
        <div>
          <label className="label" htmlFor="book-pupil">
            Pupil
          </label>
          <select id="book-pupil" name="pupil_id" className="input" required>
            {props.pupils.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name ?? p.email}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {props.children}
      <input type="hidden" name="lesson_date" value={props.selected} />
      <fieldset>
        <legend className="label">
          Slots on {props.selectedLabel} · 60 minutes
        </legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {props.slots.map((s) => (
            <label key={s.time} className="cursor-pointer">
              <input
                type="radio"
                name="start_time"
                value={s.time}
                disabled={s.disabled}
                required
                className="sr-only"
              />
              <span
                className={`flex items-center justify-center rounded-xl border px-3 py-3 text-sm font-semibold ${
                  s.disabled
                    ? "border-gold bg-slate-50 text-gold opacity-60"
                    : "slot-free"
                }`}
              >
                {s.label}
              </span>
            </label>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Tap a free slot to select it, then book below. Greyed-out slots
          are already booked, blocked, or not offered that day.
        </p>
      </fieldset>
      <div>
        <label className="label" htmlFor="book-note">
          Lesson focus (optional)
        </label>
        <input
          id="book-note"
          name="note"
          className="input"
          placeholder="e.g. Work on wedge distance control"
        />
      </div>
      {props.pupils ? (
        <p className="text-xs text-slate-500">
          Booking uses 1 of the pupil&apos;s package credits. Cancelling
          returns the credit.
        </p>
      ) : null}
      {noCredits ? (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
          You have no lesson credits — buy a package below first.
        </p>
      ) : null}
      {state.error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      <SubmitButton
        className="btn-primary"
        disabled={noCredits}
        pendingLabel="Booking…"
      >
        Book lesson — uses 1 credit
      </SubmitButton>
      <SavedNote ok={state.ok} message="Lesson booked." />
    </form>
  );
}
