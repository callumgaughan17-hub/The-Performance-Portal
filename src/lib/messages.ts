/**
 * Stage 4 — messaging helpers.
 *
 * Unread counts for the dashboard badges: unread chat messages from
 * the other side of the thread + unread in-app notifications.
 * Uses the signed-in (anon) client, so RLS is the safety net — a
 * coach only ever counts their own threads, a pupil only their own.
 *
 * Every query is error-tolerant: if schema-stage4.sql has not been
 * run yet the messages table (or the notifications read_at column)
 * does not exist, and the count is simply 0 instead of breaking the
 * dashboard.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type UnreadCounts = {
  unreadMessages: number;
  unreadNotifications: number;
};

async function countUnread(
  supabase: SupabaseClient,
  table: string,
  match: Record<string, string>,
  /** Extra "not equal" filters — used to keep message-kind rows
   * out of the unread-notification count (they are push-only and
   * hidden from the inbox, so they must not inflate its badge). */
  neq?: Record<string, string>,
): Promise<number> {
  try {
    let q = supabase.from(table).select("id", { count: "exact", head: true });
    for (const [k, v] of Object.entries(match)) q = q.eq(k, v);
    for (const [k, v] of Object.entries(neq ?? {})) q = q.neq(k, v);
    q = q.is("read_at", null);
    const { count, error } = await q;
    if (error || count == null) return 0;
    return count;
  } catch {
    return 0;
  }
}

/** Unread totals for the signed-in coach or pupil, for nav badges. */
export async function getUnreadCounts(
  supabase: SupabaseClient,
  userId: string,
  role: "coach" | "pupil",
): Promise<UnreadCounts> {
  if (role === "coach") {
    const [unreadMessages, unreadNotifications] = await Promise.all([
      countUnread(supabase, "messages", {
        coach_id: userId,
        sender_role: "pupil",
      }),
      countUnread(
        supabase,
        "notifications",
        {
          coach_id: userId,
          recipient_role: "coach",
        },
        { kind: "message" },
      ),
    ]);
    return { unreadMessages, unreadNotifications };
  }
  const [unreadMessages, unreadNotifications] = await Promise.all([
    countUnread(supabase, "messages", {
      pupil_id: userId,
      sender_role: "coach",
    }),
    countUnread(
      supabase,
      "notifications",
      {
        pupil_id: userId,
        recipient_role: "pupil",
      },
      { kind: "message" },
    ),
  ]);
  return { unreadMessages, unreadNotifications };
}

export type MessageRow = {
  id: number;
  coach_id: string;
  pupil_id: string;
  sender_role: "coach" | "pupil";
  body: string;
  read_at: string | null;
  created_at: string;
};

export type NotificationRow = {
  id: number;
  coach_id: string | null;
  pupil_id: string | null;
  recipient_role: "coach" | "pupil";
  kind: string;
  title: string;
  body: string;
  email_status: string;
  read_at: string | null;
  created_at: string;
};
