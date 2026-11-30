"use client";

import { useFormState } from "react-dom";
import {
  savePupilProfile,
  type PupilProfileResult,
} from "@/app/actions-profile";
import { SavedNote } from "@/app/saved-note";
import { SubmitButton } from "@/app/submit-button";

/**
 * Pupil profile form — the pupil edits their own display name,
 * home club, handedness, a short note for their coach, and years
 * playing golf. useFormState so a failure shows inline instead of
 * crashing the page, and a success shows a persistent SavedNote.
 *
 * Handicap is NOT edited here: current handicap lives in
 * Targets & Goals and is shown read-only on the profile page with
 * a link to /pupil/combine to change it.
 */
export function PupilProfileForm(props: {
  fullName: string;
  homeClub: string;
  handedness: "left" | "right" | null;
  about: string;
  yearsPlaying: number | null;
}) {
  const [state, action] = useFormState<PupilProfileResult, FormData>(
    savePupilProfile,
    { ok: false },
  );
  return (
    <form action={action} className="card space-y-3">
      <div>
        <label className="label" htmlFor="full-name">
          Display name
        </label>
        <input
          id="full-name"
          name="full_name"
          className="input"
          defaultValue={props.fullName}
          placeholder="e.g. Callum Gaughan"
          required
        />
      </div>
      <div>
        <label className="label" htmlFor="home-club">
          Home club
        </label>
        <input
          id="home-club"
          name="home_club"
          className="input"
          maxLength={100}
          defaultValue={props.homeClub}
          placeholder="e.g. Normanton Golf Club"
        />
      </div>
      <fieldset>
        <legend className="label">Handedness</legend>
        <div className="flex flex-wrap gap-2">
          {(
            [
              { value: "left", label: "Left-handed" },
              { value: "right", label: "Right-handed" },
              { value: "", label: "Not set" },
            ] as const
          ).map((opt) => (
            <label
              key={opt.value || "unset"}
              className="flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              <input
                type="radio"
                name="handedness"
                value={opt.value}
                defaultChecked={
                  opt.value === "" ? props.handedness === null : props.handedness === opt.value
                }
              />
              {opt.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor="about">
          About — what you want your coach to know
        </label>
        <textarea
          id="about"
          name="about"
          rows={3}
          maxLength={500}
          className="input"
          defaultValue={props.about}
          placeholder="e.g. I play off 18 at Normanton, I struggle with approach shots from 60–100 yards, and I can only practise on weekday evenings."
        />
      </div>
      <div>
        <label className="label" htmlFor="years-playing">
          Years playing golf
        </label>
        <input
          id="years-playing"
          name="years_playing"
          type="number"
          min={0}
          max={80}
          step={1}
          className="input"
          defaultValue={props.yearsPlaying ?? ""}
          placeholder="e.g. 12"
        />
      </div>
      {state.error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      <SubmitButton className="btn-primary" pendingLabel="Saving…">
        Save profile
      </SubmitButton>
      <SavedNote ok={state.ok} message="Profile saved." />
    </form>
  );
}
