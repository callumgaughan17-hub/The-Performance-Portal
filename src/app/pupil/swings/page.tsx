export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile, getSwingVideoUrl } from "@/lib/stage2";
import { checkinsUsedSinceLesson, videoToolsLocked } from "@/lib/tiers";
import { parseVoiceover } from "@/lib/voiceover";
import { SwingCard, type SwingRow } from "@/app/swing-card";
import type { CompareSwingOption } from "@/app/swing-player";
import UploadForm from "@/app/pupil/swings/upload-form";
import EmptyState from "@/app/empty-state";
import SettingsSection from "@/app/settings-section";

/** Pupil swings — upload, watch, read coach feedback. */
export default async function PupilSwingsPage() {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "pupil") redirect("/coach/swings");

  const supabase = createClient();
  const { data: swings } = await supabase
    .from("swings")
    .select("*")
    .eq("pupil_id", session.userId)
    .order("created_at", { ascending: false });
  const rows = (swings ?? []) as SwingRow[];
  const videoUrls = new Map<string, string | null>();
  for (const s of rows) {
    videoUrls.set(String(s.id), await getSwingVideoUrl(s.video_removed ? null : s.video_path));
  }
  // Signed audio URL for each saved voice-over (same private
  // bucket, same 1-hour signed URL as the video).
  const voiceoverUrls = new Map<string, string | null>();
  for (const s of rows) {
    voiceoverUrls.set(
      String(s.id),
      await getSwingVideoUrl(parseVoiceover(s.voiceover_json ?? "{}")?.audioPath ?? null),
    );
  }
  // Side-by-side options: the pupil's other swings that still have
  // a video file.
  const compareOptions = new Map<number, CompareSwingOption[]>();
  for (const s of rows) {
    compareOptions.set(
      s.id,
      rows
        .filter((o) => o.id !== s.id && !o.video_removed && o.video_path)
        .map((o) => ({
          id: o.id,
          title: o.title,
          date: o.created_at.slice(0, 10),
          videoUrl: videoUrls.get(String(o.id)) ?? null,
        })),
    );
  }
  const name = session.profile.full_name ?? session.profile.email;
  const isPaid = session.profile.pupil_tier === "paid";
  // Check-ins used since the last booked lesson (Stage 9) — shown
  // on the upload form; 0 when the count cannot be read.
  let checkinsUsed = 0;
  try {
    checkinsUsed = await checkinsUsedSinceLesson(createAdminClient(), session.userId);
  } catch {
    checkinsUsed = 0;
  }

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">My swings</h1>
          <p className="text-sm text-slate-500">
            {rows.filter((s) => s.status === "awaiting").length} waiting for
            feedback · {rows.length} total
          </p>
        </div>
        <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      {/* Upload is open to every pupil — with a coach the swing goes
        to them for feedback; without one it is the player's own
        record, watched back with the video tools. */}
      <SettingsSection title="Upload a swing" defaultOpen id="upload">
        <UploadForm
          isPaid={isPaid}
          checkinsUsed={checkinsUsed}
          hasCoach={!!session.profile.coach_id}
          bare
        />
      </SettingsSection>

      {!rows.length ? (
        <EmptyState
          title="No swings yet"
          ctaHref="#upload"
          ctaLabel="Upload your first swing"
        >
          {session.profile.coach_id
            ? "Upload your first swing above — your coach will leave feedback here."
            : "Upload your first swing above — watch it back with the video tools, and join a coach later if you want feedback on it."}
        </EmptyState>
      ) : (
        rows.map((s) => (
          <SwingCard
            key={s.id}
            swing={s}
            pupilName={name}
            videoUrl={videoUrls.get(String(s.id)) ?? null}
            voiceoverUrl={voiceoverUrls.get(String(s.id)) ?? null}
            isCoach={false}
            compareSwings={compareOptions.get(s.id) ?? []}
            videoToolsLocked={videoToolsLocked(session.profile)}
          />
        ))
      )}
    </div>
  );
}
