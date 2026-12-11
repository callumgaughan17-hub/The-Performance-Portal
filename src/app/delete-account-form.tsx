"use client";

/**
 * Delete my account form — shown in pupil Profile and Coach
 * Settings inside a collapsible SettingsSection. The server action
 * (src/app/actions-delete-account.ts) re-checks everything; the
 * client-side gating here (button disabled until DELETE is typed
 * and a password entered) is only to prevent accidents.
 */

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { deleteMyAccount } from "@/app/actions-delete-account";
import { Spinner } from "@/app/submit-button";

function DeleteButton({ enabled }: { enabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={!enabled || pending}
      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {pending ? (
        <>
          <Spinner />
          Deleting your account…
        </>
      ) : (
        "Delete my account permanently"
      )}
    </button>
  );
}

export default function DeleteAccountForm({
  role,
  isFounder,
}: {
  role: "coach" | "pupil";
  isFounder: boolean;
}) {
  const [confirmText, setConfirmText] = useState("");
  const [password, setPassword] = useState("");

  if (isFounder) {
    return (
      <p className="text-sm leading-6 text-slate-600">
        Founder accounts cannot be deleted from inside the app. This
        protects the platform owners from accidents.
      </p>
    );
  }

  return (
    <form action={deleteMyAccount} className="space-y-3">
      <p className="text-sm leading-6 text-slate-600">
        Deleting your account is <strong>permanent and cannot be undone</strong>.
        {role === "pupil" ? (
          <>
            {" "}
            Your profile, swing videos and photos, feedback, drills,
            test results, practice and round history, messages,
            bookings and unused lesson credits will be deleted, and
            you will be unlinked from your coach. Any Paid
            subscription is cancelled first so you are not charged
            again. Anonymised payment records (amount and date, with
            no name attached) are kept for accounts and tax.
          </>
        ) : (
          <>
            {" "}
            Your profile, public coach page, diary, packages, drills
            and invite code will be deleted. Your pupils are{" "}
            <strong>not</strong> deleted — they become standalone
            players and keep their own swings, tests and history —
            but their message threads with you, bookings, unused
            lesson credits with you and reward vouchers from you will
            be removed, so settle any unused credits with pupils
            first. Any coach-plan subscription is cancelled first so
            you are not charged again. Anonymised payment and
            commission records (amounts and dates, with no name
            attached) are kept for accounts and tax.
          </>
        )}
      </p>
      <div>
        <label className="label" htmlFor="delete-password">
          Your password
        </label>
        <input
          id="delete-password"
          name="delete_password"
          type="password"
          className="input"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </div>
      <div>
        <label className="label" htmlFor="delete-confirm-text">
          Type DELETE to confirm
        </label>
        <input
          id="delete-confirm-text"
          name="delete_confirm_text"
          type="text"
          className="input uppercase"
          autoComplete="off"
          autoCapitalize="characters"
          placeholder="DELETE"
          value={confirmText}
          onChange={(e) => setConfirmText(e.target.value)}
          required
        />
      </div>
      <DeleteButton enabled={confirmText.trim() === "DELETE" && password.length > 0} />
    </form>
  );
}
