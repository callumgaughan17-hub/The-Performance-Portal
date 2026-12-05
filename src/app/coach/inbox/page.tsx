export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import type { NotificationRow } from "@/lib/messages";
import InboxList from "@/app/inbox-list";

/** Coach Inbox — every notification addressed to the coach. */
export default async function CoachInboxPage() {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/inbox");

  const supabase = createClient();
  const { data: rows } = await supabase
    .from("notifications")
    .select("*")
    .eq("recipient_role", "coach")
    .eq("coach_id", session.userId)
    // Message-kind rows are not listed: a chat message lives in
    // Messages (push only, no inbox row since Dec 2026), so an
    // inbox copy would be a duplicate of the thread. Old rows
    // stay in the table as history.
    .neq("kind", "message")
    .order("created_at", { ascending: false })
    .limit(100);
  const notifications = (rows ?? []) as NotificationRow[];

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Inbox</h1>
          <p className="text-sm text-slate-500">
            Bookings, payments, lessons, feedback and drill alerts —
            {notifications.filter((n) => !n.read_at).length} unread.
          </p>
        </div>
        <Link href="/coach" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>
      <InboxList notifications={notifications} messagesHref="/coach/messages" />
    </div>
  );
}
