"use client";

import { useFormState } from "react-dom";
import { giveFeedback } from "@/app/actions-stage2";
import { SavedNote } from "@/app/saved-note";
import { SubmitButton } from "@/app/submit-button";
import { formatBytes } from "@/lib/video";
import { parseAnnotation } from "@/lib/annotation";
import { parseVoiceover } from "@/lib/voiceover";
import { SwingPlayer, type CompareSwingOption } from "@/app/swing-player";

export type SwingRow = {
  id: number;
  pupil_id: string;
  coach_id: string;
  title: string;
  club: string;
  view_type: string;
  kind: "lesson" | "checkin";
  status: "awaiting" | "reviewed";
  feedback: string;
  video_path: string | null;
  video_mime: string | null;
  video_size_bytes: number | null;
  video_seconds: number | null;
  video_removed: boolean;
  /** JSON overlay data: { strokes: [...], time: seconds | null } — "{}" until annotated (Stage 5). */
  annotation_json: string;
  /** Synced voice-over map JSON (see src/lib/voiceover.ts) — "{}"
   * until one is saved. Optional: the column lands with
   * schema-voiceover.sql; rows read before that simply lack it. */
  voiceover_json?: string;
  /** Who uploaded the video: 'pupil' (default) or 'coach' (added
   * to the pupil's profile by their coach, e.g. after a lesson).
   * Optional: the column lands with schema-coach-swing-upload.sql;
   * rows read before that simply lack it. */
  uploaded_by?: string;
  /** True when the video is protected from the 6-month tidy-up. */
  is_protected: boolean;
  created_at: string;
};

/**
 * One swing, with video playback (signed URL, 1 hour), video tools
 * (Stage 5: slow-motion scrub, coach drawing, side-by-side
 * comparison), feedback, and — for the coach — a feedback form on
 * swings still awaiting one.
 */
export function SwingCard({
  swing,
  pupilName,
  videoUrl,
  voiceoverUrl,
  isCoach,
  compareSwings,
  videoToolsLocked = false,
}: {
  swing: SwingRow;
  pupilName: string;
  videoUrl: string | null;
  /** Signed audio URL for the saved voice-over, or null. */
  voiceoverUrl: string | null;
  isCoach: boolean;
  /** Other swings from the same pupil that can be compared with. */
  compareSwings: CompareSwingOption[];
  /** Stage 9 — the pupil is on Free: video tools (drawing view,
   * slow-mo, side-by-side) are Paid-only. The video itself and the
   * written feedback below still show. */
  videoToolsLocked?: boolean;
}) {
  const annotated = parseAnnotation(swing.annotation_json).strokes.length > 0;
  const hasVoiceover = parseVoiceover(swing.voiceover_json ?? "{}") != null;
  // Stage 11 — giveFeedback returns { ok, error } (see
  // src/app/actions-stage2.ts), so a failure shows inline instead of
  // crashing the page, and a success shows a persistent SavedNote.
  const [feedbackState, feedbackAction] = useFormState<
    { ok: boolean; error?: string },
    FormData
  >(giveFeedback, { ok: false });
  return (
    <article className="card box-dark space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-slate-900">{swing.title}</h3>
          <p className="text-sm text-slate-500">
            {pupilName} · {swing.created_at.slice(0, 10)}
            {swing.club ? ` · ${swing.club}` : ""} · {swing.view_type}
            {swing.kind === "checkin" ? (
              <span className="ml-2 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-800">Check-in</span>
            ) : null}
            {swing.uploaded_by === "coach" ? (
              <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">
                {isCoach ? "Added by you" : "From your coach"}
              </span>
            ) : null}
            {annotated ? (
              <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                ✎ Annotated
              </span>
            ) : null}
            {hasVoiceover ? (
              <span className="ml-2 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-bold text-violet-800">
                🎙 Voice-over
              </span>
            ) : null}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {swing.video_seconds != null ? `${Math.round(swing.video_seconds)}s · ` : ""}
            {formatBytes(swing.video_size_bytes)}
            {swing.video_removed ? " · video tidied up after 6 months" : ""}
          </p>
        </div>
        {swing.status === "awaiting" ? (
          <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">
            ● Waiting for feedback
          </span>
        ) : (
          <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800">
            ✓ Feedback given
          </span>
        )}
      </div>

      {(videoUrl && !swing.video_removed) || hasVoiceover ? (
        <SwingPlayer
          swingId={swing.id}
          title={swing.title}
          videoUrl={videoUrl}
          annotationJson={swing.annotation_json ?? "{}"}
          voiceoverJson={swing.voiceover_json ?? "{}"}
          voiceoverUrl={voiceoverUrl}
          isCoach={isCoach}
          compareSwings={compareSwings}
          videoToolsLocked={videoToolsLocked}
        />
      ) : swing.video_path && swing.video_removed ? (
        <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-500">
          This video was tidied up after 6 months. The feedback below is kept.
        </p>
      ) : (
        <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-500">
          No video file attached to this swing.
        </p>
      )}

      {swing.feedback ? (
        <div className="rounded-xl bg-masters-50 p-3">
          <p className="text-xs font-semibold tracking-wide text-slate-500">COACH FEEDBACK</p>
          <p className="mt-1 text-sm leading-6 text-slate-900">{swing.feedback}</p>
        </div>
      ) : isCoach ? (
        <form action={feedbackAction} className="space-y-2">
          <input type="hidden" name="swing_id" value={swing.id} />
          <label className="block text-sm font-medium text-slate-700">
            Your feedback for {pupilName.split(" ")[0]}
            <textarea
              name="feedback"
              rows={3}
              required
              placeholder="What you see, what to work on next…"
              className="input mt-1"
            />
          </label>
          {feedbackState.error ? (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
              {feedbackState.error}
            </p>
          ) : null}
          <SubmitButton className="btn-primary" pendingLabel="Sending…">
            Send feedback
          </SubmitButton>
        </form>
      ) : (
        <p className="text-sm text-slate-500">Your coach hasn&apos;t left feedback on this one yet.</p>
      )}
      {/* SavedNote lives outside the form: after a save the form is
          replaced by the feedback display (swing.feedback is set), so
          a note inside the form would unmount unseen. */}
      <SavedNote ok={feedbackState.ok} message="Feedback sent." />
    </article>
  );
}
