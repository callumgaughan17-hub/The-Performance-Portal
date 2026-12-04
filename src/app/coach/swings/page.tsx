export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile, getSwingVideoUrl, formatBytes } from "@/lib/stage2";
import { videoToolsLocked } from "@/lib/tiers";
import { parseVoiceover } from "@/lib/voiceover";
import { SwingCard, type SwingRow } from "@/app/swing-card";
import type { CompareSwingOption } from "@/app/swing-player";
import { cleanupOldVideos } from "@/app/actions-stage2";
import { SubmitButton } from "@/app/submit-button";
import { PRICING } from "@/lib/pricing";
import EmptyState from "@/app/empty-state";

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
    ? await supabase.from("profiles").select("id, full_name, email, pupil_tier").in("id", pupilIds)
    : { data: [] as Array<{ id: string; full_name: string | null; email: string; pupil_tier: string }> };
  const names = new Map(
    (pupils ?? []).map((p) => [p.id, p.full_name ?? p.email]),
  );
  // Stage 9 — video tools are Paid-only for the pupil the swing
  // belongs to (prototype rule, both sides).
  const tiers = new Map(
    (pupils ?? []).map((p) => [p.id, p.pupil_tier]),
  );
  const awaiting = rows.filter((s) => s.status === "awaiting");
  const videoUrls = new Map<string, string | null>();
  for (const s of rows) {
    videoUrls.set(String(s.id), await getSwingVideoUrl(s.video_removed ? null : s.video_path));
  }
  // Signed audio URL for each saved voice-over (same private
  // bucket, same 1-hour signed URL as the video). The JSON on the
  // row holds the storage path, never a URL.
  const voiceoverUrls = new Map<string, string | null>();
  for (const s of rows) {
    voiceoverUrls.set(
      String(s.id),
      await getSwingVideoUrl(parseVoiceover(s.voiceover_json ?? "{}")?.audioPath ?? null),
    );
  }
  // Side-by-side options for each swing: the same pupil's other
  // swings that still have a video file.
  const compareOptions = new Map<number, CompareSwingOption[]>();
  for (const s of rows) {
    compareOptions.set(
      s.id,
      rows
        .filter((o) => o.pupil_id === s.pupil_id && o.id !== s.id && !o.video_removed && o.video_path)
        .map((o) => ({
          id: o.id,
          title: o.title,
          date: o.created_at.slice(0, 10),
          videoUrl: videoUrls.get(String(o.id)) ?? null,
        })),
    );
  }

  // Storage indicator (Stage 5): what is actually stored, from the
  // swing rows — counts only videos still on file, sizes are the
  // uploaded sizes. Supabase free tier is 1 GB total storage.
  const stored = rows.filter((s) => s.video_path && !s.video_removed);
  const totalBytes = stored.reduce((sum, s) => sum + (s.video_size_bytes ?? 0), 0);
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - PRICING.videoStorage.deleteAfterMonths);
  const dueCount = stored.filter(
    (s) => !s.is_protected && new Date(s.created_at) < cutoff,
  ).length;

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

      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-xl text-masters-800">Swing video storage</h2>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">
            {`${stored.length} video${stored.length === 1 ? "" : "s"} · ≈ ${formatBytes(totalBytes)} of 1 GB`}
          </span>
        </div>
        <p className="mt-1 text-sm leading-6 text-slate-600">
          Uploads are capped at 30 seconds and 25 MB, and compressed on the
          way in where the pupil&apos;s device allows it. Videos over 6 months
          old are tidied away — except each pupil&apos;s latest swing, any
          annotated swing and any video with coach feedback on it.
        </p>
        <p className="mt-2 text-sm font-medium text-slate-800">
          {dueCount > 0
            ? `${dueCount} video${dueCount === 1 ? "" : "s"} past the 6-month mark and due for removal.`
            : "No videos are due for removal right now."}
        </p>
      </div>

      {/* Stacked (not a row): the text used to sit beside the button
          in a flex row and overlapped it — the button's full-width
          .btn-secondary style fights the row's shrink-0. Stacked,
          the text wraps above a full-width button and can never
          collide with it. */}
      <form action={cleanupOldVideos} className="card space-y-3">
        <p className="text-sm text-slate-600">
          Tidy up videos older than 6 months. The latest swing, any swing
          with feedback and any annotated swing are always kept — only the
          video file goes, the swing and feedback stay.
        </p>
        <SubmitButton className="btn-secondary px-4 py-2" pendingLabel="Tidying…">
          Tidy old videos
        </SubmitButton>
      </form>

      {!rows.length ? (
        <EmptyState
          title="No swings yet"
          ctaHref="/coach"
          ctaLabel="Invite a pupil"
        >
          When a pupil uploads a swing it lands here, waiting for your
          feedback. Pupils upload from their Swings page (max 30 seconds,
          25 MB).
        </EmptyState>
      ) : (
        rows.map((s) => (
          <SwingCard
            key={s.id}
            swing={s}
            pupilName={names.get(s.pupil_id) ?? "Pupil"}
            videoUrl={videoUrls.get(String(s.id)) ?? null}
            voiceoverUrl={voiceoverUrls.get(String(s.id)) ?? null}
            isCoach
            compareSwings={compareOptions.get(s.id) ?? []}
            videoToolsLocked={videoToolsLocked({ pupil_tier: (tiers.get(s.pupil_id) ?? "free") as "free" | "paid" })}
          />
        ))
      )}
    </div>
  );
}
