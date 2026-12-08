"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile, getScopedPupil } from "@/lib/stage2";
import { canSendMessage } from "@/lib/tiers";
import { COACH_FROZEN_MESSAGE, coachCanWrite } from "@/lib/coach-billing";
import { sendPushToUser } from "@/lib/push";

/* ------------------------------------------------------------------ */
/* Stage 4 — messaging + Inbox                                        */
/* ------------------------------------------------------------------ */

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

const MAX_BODY = 2000;

export type SendMessageResult = { ok: boolean; error?: string };

/**
 * Send a chat message in a coach–pupil thread. There is one thread
 * per coach–pupil pair: the coach picks the pupil, a pupil always
 * writes to their own coach. No email is sent for chat messages —
 * the recipient sees the unread badge on Messages; email is reserved
 * for the event reminders (lesson tomorrow, feedback ready, drill
 * due), so a chatty thread never spams anyone's inbox. Sending
 * does NOT create an inbox notification: the message itself lives
 * in Messages (which has its own unread state), so an inbox "New
 * message" row would be a duplicate of the thread. The recipient
 * still gets a web push, sent directly (no notification row).
 *
 * Stage 11 — returns a result object instead of throwing for
 * validation failures, so the thread can clear the composer on ok
 * and show the error inline on failure (the Stage 6 pattern).
 * Only missing auth / not-your-pupil still throw. Takes the
 * useFormState (_prev, fd) shape.
 */
export async function sendMessage(
  _prev: SendMessageResult,
  fd: FormData,
): Promise<SendMessageResult> {
  const session = await getSessionProfile();
  if (!session) throw new Error("Sign in first.");
  const body = str(fd, "body");
  if (!body) return { ok: false, error: "Write a message first." };
  if (body.length > MAX_BODY) {
    return { ok: false, error: `Keep messages under ${MAX_BODY} characters.` };
  }
  const admin = createAdminClient();
  let coachId: string;
  let pupilId: string;
  if (session.profile.role === "coach") {
    const pupil = await getScopedPupil(str(fd, "pupil_id"), session);
    if (!pupil) throw new Error("That pupil is not one of yours.");
    // Coach billing — a frozen coach cannot send messages.
    if (!(await coachCanWrite(admin, session.profile))) {
      return { ok: false, error: COACH_FROZEN_MESSAGE };
    }
    coachId = session.userId;
    pupilId = pupil.id;
  } else {
    if (!session.profile.coach_id) {
      return {
        ok: false,
        error: "Join your coach first (you need an invite code) before messaging.",
      };
    }
    // Stage 9 — messaging is Paid for pupils: Free pupils are
    // read-only (they can read the coach's messages, not send their
    // own). Coaches can always message a Free pupil.
    if (!canSendMessage(session.profile, "pupil")) {
      return {
        ok: false,
        error:
          "Messaging is a Paid feature — on the Free plan you can read your coach's messages but not send your own. Upgrade to Paid (£14.99/month) to message your coach.",
      };
    }
    coachId = session.profile.coach_id;
    pupilId = session.userId;
  }
  const { data: inserted, error } = await admin
    .from("messages")
    .insert({
      coach_id: coachId,
      pupil_id: pupilId,
      sender_role: session.profile.role,
      body,
      read_at: null,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  // Notify the recipient with a web push only — no inbox row (see
  // the header comment: the thread in Messages is the record).
  // Best-effort and awaited inside try/catch: a push failure must
  // never fail the message send. (Awaited rather than floating: a
  // floating promise can be dropped when the serverless function
  // returns, which would silently lose the push. sendPushToUser
  // never throws, so this is belt and braces.)
  try {
    const senderName =
      session.profile.full_name?.trim() ||
      (session.profile.role === "coach" ? "Your coach" : "Your pupil");
    const recipientId =
      session.profile.role === "coach" ? pupilId : coachId;
    await sendPushToUser(recipientId, {
      title: `New message from ${senderName}`,
      body: body.length > 100 ? `${body.slice(0, 97)}…` : body,
      url:
        session.profile.role === "coach"
          ? "/pupil/messages"
          : "/coach/messages",
      tag: `message-${(inserted as { id: number } | null)?.id ?? Date.now()}`,
    });
  } catch (e) {
    console.error("message push failed:", e instanceof Error ? e.message : e);
  }
  revalidatePath("/coach/messages");
  revalidatePath("/pupil/messages");
  revalidatePath("/coach");
  revalidatePath("/pupil");
  return { ok: true };
}

/**
 * Mark a thread read — every unread message from the OTHER side in
 * that thread gets read_at = now. Called when the thread is opened
 * (see src/app/mark-thread-read.tsx), so the unread badge clears
 * as soon as the messages have been seen.
 */
export async function markThreadRead(pupilId: string): Promise<void> {
  const session = await getSessionProfile();
  if (!session) return;
  const admin = createAdminClient();
  if (session.profile.role === "coach") {
    const pupil = await getScopedPupil(pupilId, session);
    if (!pupil) return;
    await admin
      .from("messages")
      .update({ read_at: new Date().toISOString() })
      .eq("coach_id", session.userId)
      .eq("pupil_id", pupil.id)
      .eq("sender_role", "pupil")
      .is("read_at", null);
  } else {
    if (pupilId !== session.userId || !session.profile.coach_id) return;
    await admin
      .from("messages")
      .update({ read_at: new Date().toISOString() })
      .eq("coach_id", session.profile.coach_id)
      .eq("pupil_id", session.userId)
      .eq("sender_role", "coach")
      .is("read_at", null);
  }
  revalidatePath("/coach/messages");
  revalidatePath("/pupil/messages");
  revalidatePath("/coach");
  revalidatePath("/pupil");
}

/**
 * Mark one notification read. The row must belong to the caller
 * (recipient_role + matching coach_id / pupil_id) — a coach can
 * never mark a pupil's notification read, or the other way round.
 */
export async function markNotificationRead(fd: FormData) {
  const session = await getSessionProfile();
  if (!session) throw new Error("Sign in first.");
  const id = Number(fd.get("notification_id"));
  if (!Number.isFinite(id)) throw new Error("That notification was not found.");
  const admin = createAdminClient();
  const { data: row } = await admin
    .from("notifications")
    .select("id, recipient_role, coach_id, pupil_id")
    .eq("id", id)
    .single();
  if (!row) throw new Error("That notification was not found.");
  const mine =
    (row.recipient_role === "coach" &&
      session.profile.role === "coach" &&
      row.coach_id === session.userId) ||
    (row.recipient_role === "pupil" &&
      session.profile.role === "pupil" &&
      row.pupil_id === session.userId);
  if (!mine) throw new Error("That notification is not yours.");
  const { error } = await admin
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/coach/inbox");
  revalidatePath("/pupil/inbox");
  revalidatePath("/coach");
  revalidatePath("/pupil");
}

/** Mark every unread notification of the caller read, in one go. */
export async function markAllNotificationsRead() {
  const session = await getSessionProfile();
  if (!session) throw new Error("Sign in first.");
  const admin = createAdminClient();
  const q = admin
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq(
      "recipient_role",
      session.profile.role === "coach" ? "coach" : "pupil",
    )
    .is("read_at", null);
  const { error } =
    session.profile.role === "coach"
      ? await q.eq("coach_id", session.userId)
      : await q.eq("pupil_id", session.userId);
  if (error) throw new Error(error.message);
  revalidatePath("/coach/inbox");
  revalidatePath("/pupil/inbox");
  revalidatePath("/coach");
  revalidatePath("/pupil");
}
