"use client";

import { useFormState } from "react-dom";
import {
  setSessionClubTarget,
  type SetSessionClubTarget,
} from "@/app/actions-practice-import";
import { SubmitButton } from "@/app/submit-button";

/** Set (or clear) the target for one club's shots in an already
 * imported session. Blank + save clears the target and its SG. */
export default function SetClubTargetForm({
  sessionId,
  club,
  shotCount,
  avgCarryYds,
  currentTarget,
}: {
  sessionId: number;
  club: string;
  shotCount: number;
  avgCarryYds: number | null;
  currentTarget: number | null;
}) {
  const [state, action] = useFormState<SetSessionClubTarget, FormData>(
    setSessionClubTarget,
    { ok: false },
  );
  return (
    <form action={action} className="rounded-lg border border-slate-200 p-2">
      <label className="block">
        <span className="text-xs font-medium text-slate-600">
          {club} — {shotCount} shot{shotCount === 1 ? "" : "s"}
          {avgCarryYds != null ? `, avg carry ${avgCarryYds.toFixed(1)} yds` : ""}
          {currentTarget != null ? ` · target ${currentTarget} yds` : " · no target"}
        </span>
        <span className="mt-1 flex gap-2">
          <input
            type="number"
            name="target_yards"
            className="input"
            placeholder="e.g. 175"
            min={20}
            max={400}
            defaultValue={currentTarget ?? ""}
          />
          <SubmitButton className="btn-primary" pendingLabel="Saving…">
            Set target
          </SubmitButton>
        </span>
      </label>
      <input type="hidden" name="session_id" value={sessionId} />
      <input type="hidden" name="club" value={club} />
      {state.error ? (
        <p className="mt-1 text-sm font-medium text-red-700">{state.error}</p>
      ) : null}
      {state.ok ? (
        <p className="mt-1 text-sm text-emerald-700">Target saved — shots re-scored.</p>
      ) : null}
    </form>
  );
}
