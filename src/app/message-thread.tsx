"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useFormState } from "react-dom";
import { sendMessage, type SendMessageResult } from "@/app/actions-stage4";
import { SubmitButton } from "@/app/submit-button";
import { WebOnly } from "@/app/web-only";
import type { MessageRow } from "@/lib/messages";
import MarkThreadRead from "@/app/mark-thread-read";

/**
 * One coach–pupil chat thread: message bubbles + send box.
 * Shared by /coach/messages (coach picks the pupil) and
 * /pupil/messages (one thread, with their coach).
 * Stage 9 — `canSend` is false for a Free pupil: messaging is Paid,
 * so they read the thread but cannot send (the server refuses too).
 * Stage 11 — the composer clears after a successful send, and a
 * failed send shows the error inline (same red box as the other
 * forms) instead of the generic "Application error" page. A failed
 * send keeps the typed text so it can be retried.
 */
export default function MessageThread({
  pupilId,
  otherName,
  messages,
  currentRole,
  canSend = true,
}: {
  pupilId: string;
  otherName: string;
  messages: MessageRow[];
  currentRole: "coach" | "pupil";
  canSend?: boolean;
}) {
  const [state, formAction] = useFormState<SendMessageResult, FormData>(
    sendMessage,
    { ok: true },
  );
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lastStateRef = useRef(state);
  useEffect(() => {
    // A new state object means a send finished: clear the composer
    // only on success, so a failed send keeps the text to retry.
    if (state !== lastStateRef.current) {
      lastStateRef.current = state;
      if (state.ok && textareaRef.current) {
        textareaRef.current.value = "";
      }
    }
  }, [state]);

  return (
    <div className="space-y-4">
      <MarkThreadRead pupilId={pupilId} />
      {messages.length === 0 ? (
        <div className="card box-dark text-center">
          <p className="font-display text-xl text-masters-800">No messages yet</p>
          <p className="mt-2 text-sm text-slate-500">
            Say hello to {otherName} — messages here stay between the two
            of you, and only the two of you can see them.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {messages.map((m) => {
            const mine = m.sender_role === currentRole;
            return (
              <li
                key={m.id}
                className={`flex ${mine ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm shadow-sm ${
                    mine
                      ? "rounded-br-md bg-masters-600 text-white"
                      : "rounded-bl-md border border-slate-200 bg-white text-slate-900"
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                  <p
                    className={`mt-1 text-right text-[11px] ${
                      mine ? "text-masters-100" : "text-slate-400"
                    }`}
                  >
                    {new Date(m.created_at).toLocaleString("en-GB", {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {canSend ? (
        <form action={formAction} className="card box-dark space-y-3">
          <input type="hidden" name="pupil_id" value={pupilId} />
          <label className="label" htmlFor="message-body">
            Message {otherName}
          </label>
          <textarea
            ref={textareaRef}
            id="message-body"
            name="body"
            rows={3}
            maxLength={2000}
            required
            className="input"
            placeholder="Type your message…"
          />
          {!state.ok && state.error ? (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
              {state.error}
            </p>
          ) : null}
          <SubmitButton className="btn-primary" pendingLabel="Sending…">
            Send message
          </SubmitButton>
        </form>
      ) : (
        <p className="rounded-xl bg-azalea-100 px-3 py-2 text-sm text-azalea-800">
          You are on the Free plan, so you can read your coach&apos;s
          messages here but not send your own. Paid (£14.99/month) opens
          messaging
          <WebOnly fallback=".">
            {" — see "}
            <Link href="/pupil/plan" className="font-semibold underline">your plan</Link>.
          </WebOnly>
        </p>
      )}
    </div>
  );
}
