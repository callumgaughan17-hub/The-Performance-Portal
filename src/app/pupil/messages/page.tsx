export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import type { MessageRow } from "@/lib/messages";
import MessageThread from "@/app/message-thread";

/**
 * Pupil messages — one thread, with their coach. Opening the page
 * marks the coach's unread messages read (see MarkThreadRead in the
 * thread component).
 */
export default async function PupilMessagesPage() {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "pupil") redirect("/coach/messages");

  if (!session.profile.coach_id) {
    return (
      <div className="space-y-5">
        <section className="flex items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-bold text-masters-800">Messages</h1>
          <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
            ← Dashboard
          </Link>
        </section>
        <div className="card box-dark text-center">
          <p className="font-display text-xl text-masters-800">No coach yet</p>
          <p className="mt-2 text-sm text-slate-500">
            Join your coach with their invite code first — then you can
            message them here.
          </p>
          <Link href="/join" className="btn-primary mt-4">
            Join my coach
          </Link>
        </div>
      </div>
    );
  }

  const supabase = createClient();
  const { data: coach } = await supabase
    .from("profiles")
    .select("full_name, email")
    .eq("id", session.profile.coach_id)
    .single();
  const coachName =
    (coach as { full_name: string | null; email: string } | null)?.full_name ??
    (coach as { email: string } | null)?.email ??
    "Your coach";

  const { data: rows } = await supabase
    .from("messages")
    .select("*")
    .eq("pupil_id", session.userId)
    .order("created_at", { ascending: true })
    .limit(200);
  const messages = (rows ?? []) as MessageRow[];

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Messages</h1>
          <p className="text-sm text-slate-500">
            Chat with {coachName} — private to the two of you.
          </p>
        </div>
        <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>
      <MessageThread
        pupilId={session.userId}
        otherName={coachName}
        messages={messages}
        currentRole="pupil"
        canSend={session.profile.pupil_tier === "paid"}
      />
    </div>
  );
}
