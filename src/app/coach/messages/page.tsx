export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import type { MessageRow } from "@/lib/messages";
import MessageThread from "@/app/message-thread";
import EmptyState from "@/app/empty-state";

/**
 * Coach messages — one thread per pupil. The list shows the latest
 * message and an unread count per pupil; tapping one opens the
 * thread (?pupil=<id>). Opening a thread marks the pupil's unread
 * messages read (see MarkThreadRead in the thread component).
 */
export default async function CoachMessagesPage({
  searchParams,
}: {
  searchParams?: { pupil?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/messages");

  const supabase = createClient();
  const { data: pupils } = await supabase
    .from("profiles")
    .select("id, full_name, email")
    .eq("coach_id", session.userId)
    .eq("role", "pupil")
    .order("created_at", { ascending: true });

  // All of the coach's messages, newest first — grouped in code
  // (one thread per pupil; a beta coach has a handful of pupils).
  // If schema-stage4.sql has not been run yet this errors and the
  // list simply comes back empty instead of breaking the page.
  const { data: allMessages } = await supabase
    .from("messages")
    .select("*")
    .eq("coach_id", session.userId)
    .order("created_at", { ascending: false })
    .limit(200);
  const messages = (allMessages ?? []) as MessageRow[];

  const selectedId = searchParams?.pupil ?? "";
  const selected = (pupils ?? []).find(
    (p: { id: string }) => p.id === selectedId,
  );
  const pupilName = (p: { full_name: string | null; email: string }) =>
    p.full_name ?? p.email;

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Messages</h1>
          <p className="text-sm text-slate-500">
            Chat with your pupils — one thread each, private to the two
            of you.
          </p>
        </div>
        <Link href="/coach" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      {selected ? (
        <>
          <Link
            href="/coach/messages"
            className="text-sm font-semibold text-masters-700 underline"
          >
            ← All pupils
          </Link>
          <h2 className="font-display text-xl text-masters-800">
            {pupilName(selected)}
          </h2>
          <MessageThread
            pupilId={selected.id}
            otherName={pupilName(selected)}
            messages={messages
              .filter((m) => m.pupil_id === selected.id)
              .slice()
              .reverse()}
            currentRole="coach"
          />
        </>
      ) : (pupils ?? []).length === 0 ? (
        <EmptyState
          title="No pupils yet"
          ctaHref="/coach#invite"
          ctaLabel="Share your invite code"
        >
          Share your invite code from the dashboard — pupils appear
          here once they join.
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {(pupils ?? []).map((p: { id: string; full_name: string | null; email: string }) => {
            const thread = messages.filter((m) => m.pupil_id === p.id);
            const last = thread[0];
            const unread = thread.filter(
              (m) => m.sender_role === "pupil" && !m.read_at,
            ).length;
            return (
              <li key={p.id}>
                <Link
                  href={`/coach/messages?pupil=${p.id}`}
                  className="card box-dark flex items-center justify-between gap-3 p-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      {pupilName(p)}{" "}
                      {unread > 0 ? (
                        <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-azalea-500 px-1.5 text-xs font-bold text-white">
                          {unread}
                        </span>
                      ) : null}
                    </p>
                    <p className="truncate text-sm text-slate-500">
                      {last
                        ? `${last.sender_role === "coach" ? "You: " : ""}${last.body}`
                        : "No messages yet — say hello."}
                    </p>
                    {last ? (
                      <p className="mt-0.5 text-xs text-slate-400">
                        {new Date(last.created_at).toLocaleString("en-GB", {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    ) : null}
                  </div>
                  <span className="shrink-0 text-sm font-semibold text-masters-700">›</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
