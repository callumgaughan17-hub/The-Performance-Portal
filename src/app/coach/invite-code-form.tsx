"use client";

import { useState } from "react";
import { useFormState } from "react-dom";
import { createInviteCode, type InviteCodeResult } from "@/app/actions";
import { SubmitButton } from "@/app/submit-button";

/**
 * Coach invite-code form (Stage 11 fix).
 *
 * The old form was a plain <form action={createInviteCode}> in the
 * server dashboard: the action returned the code string, the page
 * never re-rendered with it, and the button just reverted to
 * "Create my invite code" until a manual reload. This client form
 * reads the returned code from useFormState and shows it (plus the
 * invite link) immediately — no reload.
 */
export default function InviteCodeForm({ appUrl }: { appUrl: string }) {
  const [state, action] = useFormState<InviteCodeResult, FormData>(
    createInviteCode,
    { ok: false },
  );
  const [copied, setCopied] = useState(false);

  if (state.ok && state.code) {
    const joinUrl = `${appUrl}/join?code=${state.code}`;
    return (
      <div className="space-y-3">
        <p className="rounded-xl bg-masters-50 px-4 py-3 text-center text-lg font-bold tracking-widest text-masters-700">
          {state.code}
        </p>
        <p className="text-xs text-slate-500">
          Invite link: {joinUrl}
        </p>
        <button
          type="button"
          className="btn-secondary w-auto px-4 py-2"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(joinUrl);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? "Copied!" : "Copy invite link"}
        </button>
      </div>
    );
  }

  return (
    <form action={action}>
      {state.error ? (
        <p className="mb-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
      ) : null}
      <SubmitButton className="btn-primary" pendingLabel="Creating code…">
        Create my invite code
      </SubmitButton>
    </form>
  );
}
