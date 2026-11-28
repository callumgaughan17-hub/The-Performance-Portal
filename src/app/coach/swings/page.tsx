export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile, getSwingVideoUrl } from "@/lib/stage2";
import { SwingCard, type SwingRow } from "@/app/swing-card";
import { cleanupOldVideos } from "@/app/actions-stage2";
import { SubmitButton } from "@/app/submit-button";

/** Coach swing inbox — awaiting feedback first, then reviewed. */
export default async function CoachSwingsPage() {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/swings");

  const supabase = createClient();
  const { data: swings } = await supabase
    .from("swings")
    .select("*")
    .eq("coach_id", session.userId)
    .order("created_at", { ascending: false });
  const rows = (swings ?? []) as SwingRow[];
  const pupilIds = [...new Set(rows.map((s) => s.pupil_id))];
  const { data: pupils } = pupilIds.length
    ? await supabase.from("profiles").select("id, full_name, email").in("id", pupilIds)
    : { data: [] as Array<{ id: string; full_name: string | null; email: string }> };
  const names = new Map(
    (pupils ?? []).map((p) => [p.id, p.full_name ?? p.email]),
  );
  const awaiting = rows.filter((s) => s.status === "awaiting");
  const videoUrls = new Map<string, string | null>();
  for (const s of rows) {
    videoUrls.set(String(s.id), await getSwingVideoUrl(s.video_removed ? null : s.video_path));
  }

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Swings</h1>
          <p className="text-sm text-slate-500">
            {awaiting.length} waiting for feedback · {rows.length} total
          </p>
        </div>
        <Link href="/coach" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      <form action={cleanupOldVideos} className="card flex items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Tidy up videos older than 6 months. The latest swing, any swing
          with feedback and any annotated swing are always kept — only the
          video file goes, the swing and feedback stay.
        </p>
        <SubmitButton className="btn-secondary w-auto shrink-0 px-4 py-2" pendingLabel="Tidying…">
          Tidy old videos
        </SubmitButton>
      </form>

      {!rows.length ? (
        <div className="card text-center">
          <p className="font-display text-xl text-masters-800">No swings yet</p>
          <p className="mt-2 text-sm text-slate-500">
            When a pupil uploads a swing it lands here, waiting for your
            feedback. Pupils upload from their Swings page (max 30 seconds,
            25 MB).
          </p>
        </div>
      ) : (
        rows.map((s) => (
          <SwingCard
            key={s.id}
            swing={s}
            pupilName={names.get(s.pupil_id) ?? "Pupil"}
            videoUrl={videoUrls.get(String(s.id)) ?? null}
            isCoach
          />
        ))
      )}
    </div>
  );
}
