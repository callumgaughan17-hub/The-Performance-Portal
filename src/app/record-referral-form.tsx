"use client";

import { useState } from "react";
import { useFormState } from "react-dom";
import { recordReferral, type Stage7Result } from "@/app/actions-stage7";
import { SubmitButton } from "@/app/submit-button";

/** Pupil records a player they referred, by name. The coach
 * confirms it in Rewards when the player joins, which releases
 * the referrer's 10% voucher (the Muse prototype's flow). */
export default function RecordReferralForm() {
  const [state, action] = useFormState<Stage7Result, FormData>(recordReferral, {
    ok: false,
  });
  const [name, setName] = useState("");

  return (
    <form
      action={(fd: FormData) => {
        setName("");
        action(fd);
      }}
      className="mt-3 space-y-2"
    >
      <label className="label" htmlFor="referred-name">
        Referred a player? Add their name
      </label>
      <div className="flex gap-2">
        <input
          id="referred-name"
          name="referred_name"
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Alex Smith"
          maxLength={80}
          autoComplete="off"
        />
        <SubmitButton className="btn-secondary w-auto shrink-0 px-4 py-2" pendingLabel="Recording…">
          Record
        </SubmitButton>
      </div>
      {state.error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
      ) : null}
      {state.ok ? (
        <p className="rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800">
          Recorded — your coach confirms it in Rewards when they join, and your 10% code
          appears below.
        </p>
      ) : null}
    </form>
  );
}
