"use client";

import { useFormState } from "react-dom";
import { useState } from "react";
import { bookLesson, type Stage3Result } from "@/app/actions-stage3";
import { SavedNote } from "@/app/saved-note";
import { SubmitButton } from "@/app/submit-button";

/**
 * One bookable slot, precomputed server-side (labels already say
 * "Booked" / "Blocked" / "Not offered" / "30 min only" or the
 * formatted time) so this client component needs no booking
 * helpers of its own. `disabled`/`label` are for a 30-minute
 * lesson starting at this slot, `disabled60`/`label60` for a
 * 60-minute one — a 60-minute lesson also needs the following
 * half hour free and must end by 20:00.
 * Slot button styling lives in globals.css (.slot-free): free
 * slots are full gold buttons, selected is dark green with gold
 * text — plain CSS classes, because .box-dark remapping would
 * rewrite Tailwind colours here.
 */
export type BookableSlot = {
  time: string;
  label: string;
  disabled: boolean;
  /** A 60-minute lesson starting at this slot. */
  label60: string;
  disabled60: boolean;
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
  /** Pupil side only: per-pool balances. A length is offered only
   *  when its pool holds a credit — 30- and 60-minute credits are
   *  separate pools. */
  left30?: number;
  left60?: number;
  children?: React.ReactNode;
  /** Inside a SettingsSection the box is the card and the heading,
      so the form renders bare (no .card wrapper, no own heading).
      Default off — every other caller keeps the card. */
  bare?: boolean;
}) {
  const [state, action] = useFormState<Stage3Result, FormData>(bookLesson, {
    ok: false,
  });
  const noCredits =
    props.left30 != null && props.left60 != null && props.left30 <= 0 && props.left60 <= 0;
  // Each length draws from its own pool — offer 30 only when the
  // 30-minute pool holds a credit, 60 only when the 60-minute pool
  // does. Default to 60 when it is affordable, else 30.
  const canAfford30 = props.left30 == null || props.left30 >= 1;
  const canAfford60 = props.left60 == null || props.left60 >= 1;
  const [duration, setDuration] = useState(canAfford60 ? 60 : 30);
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
      <input type="hidden" name="duration_mins" value={duration} />
      <fieldset>
        <legend className="label">Lesson length</legend>
        <div className="flex gap-2" role="radiogroup" aria-label="Lesson length">
          <label
            className={`flex-1 cursor-pointer rounded-xl border px-3 py-2 text-sm font-semibold ${
              !canAfford30
                ? "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400"
                : duration === 30
                  ? "border-masters-600 bg-masters-50 text-masters-800"
                  : "border-slate-300 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <input
              type="radio"
              name="duration-choice"
              className="sr-only"
              checked={duration === 30}
              disabled={!canAfford30}
              onChange={() => setDuration(30)}
            />
            30 minutes
            <span className="block text-xs font-normal text-slate-500">
              {canAfford30 ? "Uses 1 30-minute credit" : "No 30-minute credits — buy a 30-min package below"}
            </span>
          </label>
          <label
            className={`flex-1 cursor-pointer rounded-xl border px-3 py-2 text-sm font-semibold ${
              !canAfford60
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
              disabled={!canAfford60}
              onChange={() => setDuration(60)}
            />
            60 minutes
            <span className="block text-xs font-normal text-slate-500">
              {canAfford60 ? "Uses 1 60-minute credit" : "No 60-minute credits — buy a package below"}
            </span>
          </label>
        </div>
      </fieldset>
      {/* key={duration}: switching length clears the picked slot —
        a start that was free for 30 minutes may not be free for 60
        (and 19:30 cannot start a 60-minute lesson at all). */}
      <fieldset key={duration}>
        <legend className="label">
          Slots on {props.selectedLabel} · {duration} minutes
        </legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {props.slots.map((s) => {
            const disabled = duration === 60 ? s.disabled60 : s.disabled;
            const label = duration === 60 ? s.label60 : s.label;
            return (
              <label key={s.time} className="cursor-pointer">
                <input
                  type="radio"
                  name="start_time"
                  value={s.time}
                  disabled={disabled}
                  required
                  className="sr-only"
                />
                <span
                  className={`flex items-center justify-center rounded-xl border px-3 py-3 text-sm font-semibold ${
                    disabled
                      ? "border-gold bg-slate-50 text-gold opacity-60"
                      : "slot-free"
                  }`}
                >
                  {label}
                </span>
              </label>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Tap a free slot to select it, then book below. Greyed-out slots
          are already booked, blocked, or not offered that day.
          {duration === 60
            ? " A slot marked “30 min only” has a lesson or a block starting in the next half hour."
            : ""}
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
          A 60-minute lesson uses 1 60-minute credit; a 30-minute
          lesson uses 1 30-minute credit. Cancelling returns the
          credit to the same pool.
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
        Book lesson — uses 1 {duration}-minute credit
      </SubmitButton>
      <SavedNote ok={state.ok} message="Lesson booked." />
    </form>
  );
}
