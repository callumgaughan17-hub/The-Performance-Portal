"use client";

import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { getSwingUploadUrl, recordSwing } from "@/app/actions-stage2";
import { Spinner } from "@/app/submit-button";
import { VIDEO_LIMITS, compressVideoFile, formatBytes } from "@/lib/video";
import { PRICING } from "@/lib/pricing";

/**
 * Pupil swing upload — checks the 30-second / 25 MB limits in the
 * browser (from the file's own metadata), compresses the clip on the
 * device where the browser allows it (Stage 5 — best-effort, the
 * original file is uploaded when compression is not possible or not
 * smaller), uploads the file straight to Supabase Storage via a
 * signed URL, then records the swing. No video file ever passes
 * through the Next.js server.
 *
 * Stage 9 — the swing type is Lesson swing or Check-in between
 * lessons (the prototype's wording). Free pupils get no check-ins;
 * Paid pupils get 3 since their last booked lesson. The server
 * enforces the same rule in getSwingUploadUrl + recordSwing, so
 * these notes are only the early warning — the server is the guard.
 */
export default function UploadForm({
  isPaid,
  checkinsUsed,
  /** False for a standalone player: no coach inbox to send to, so
      the success note and intro copy say so. Default true — every
      other caller is a coach-linked pupil. */
  hasCoach = true,
  /** Inside a SettingsSection the box is the card and the heading,
      so the form renders bare (no .card wrapper, no own heading).
      Default off — every other caller keeps the card. */
  bare = false,
}: {
  isPaid: boolean;
  checkinsUsed: number;
  hasCoach?: boolean;
  bare?: boolean;
}) {
  const checkinLimit = PRICING.pupil.paid.videoCheckInsBetweenLessons;
  const checkinsFull = isPaid && checkinsUsed >= checkinLimit;
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [club, setClub] = useState("");
  const [viewType, setViewType] = useState("Face-on");
  const [kind, setKind] = useState("lesson");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(null);
    setStatus(null);
    const picked = fileRef.current?.files?.[0];
    if (!picked) {
      setError("Choose a video file first.");
      return;
    }
    // Stage 9 — early warning for the check-in rule (the server
    // re-checks before the upload and again when recording).
    if (kind === "checkin" && !isPaid) {
      setError(
        "On the Free plan, swings are added at a booked lesson only — there are no between-lesson check-ins. Upgrade to Paid (£14.99/month) for 3 check-ins between lessons.",
      );
      return;
    }
    if (kind === "checkin" && checkinsFull) {
      setError(
        `You have used all ${checkinLimit} check-ins since your last booked lesson — the next ${checkinLimit} open up after your next lesson.`,
      );
      return;
    }
    setBusy(true);
    try {
      if (picked.size > VIDEO_LIMITS.maxBytes) {
        throw new Error(
          `That video is ${(picked.size / (1024 * 1024)).toFixed(1)} MB — the limit is 25 MB. Trim it to 30 seconds or less and try again.`,
        );
      }
      // Read the duration from the file's own metadata. Gives up
      // after 5 s (unknown duration) rather than hanging the form
      // when the browser never loads the metadata.
      const seconds = await new Promise<number | null>((resolve) => {
        const url = URL.createObjectURL(picked);
        const v = document.createElement("video");
        v.preload = "metadata";
        let settled = false;
        const finish = (s: number | null) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          URL.revokeObjectURL(url);
          resolve(s);
        };
        const timer = setTimeout(() => finish(null), 5_000);
        v.onloadedmetadata = () => {
          finish(Number.isFinite(v.duration) ? v.duration : null);
        };
        v.onerror = () => {
          finish(null);
        };
        v.src = url;
      });
      if (seconds != null && seconds > VIDEO_LIMITS.maxSeconds) {
        throw new Error(
          `That video is ${Math.round(seconds)} seconds — the limit is 30 seconds. Trim it and try again.`,
        );
      }
      // Stage 5: compress on the device where the browser allows it.
      // Best-effort — if it fails or is not smaller, the original
      // file is uploaded instead, never a broken upload. Compression
      // has its own internal timeouts, but never let it hold the
      // upload hostage: after 30 s, upload the original file.
      let file = picked;
      setStatus("Compressing video on your device…");
      const compressed = await Promise.race([
        compressVideoFile(picked),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 30_000)),
      ]);
      if (compressed) {
        file = compressed;
        setStatus(
          `Compressed ${formatBytes(picked.size)} → ${formatBytes(compressed.size)} — uploading the smaller file.`,
        );
      } else {
        setStatus(null);
      }
      const { token, path, signedUrl } = await getSwingUploadUrl({
        fileName: file.name,
        mime: file.type || "video/mp4",
        sizeBytes: file.size,
        seconds,
        kind: kind === "checkin" ? "checkin" : "lesson",
      });
      // Upload straight to Supabase Storage with the signed URL.
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from("swing-videos")
        .uploadToSignedUrl(path, token, file, {
          contentType: file.type || "video/mp4",
          upsert: false,
        });
      if (uploadError) throw new Error(uploadError.message);
      void signedUrl;
      const fd = new FormData();
      fd.set("video_path", path);
      fd.set("title", title.trim() || file.name.replace(/\.[^.]+$/, ""));
      fd.set("club", club.trim());
      fd.set("view_type", viewType);
      fd.set("kind", kind);
      fd.set("video_mime", file.type || "video/mp4");
      fd.set("video_size_bytes", String(file.size));
      if (seconds != null) fd.set("video_seconds", String(Math.round(seconds * 10) / 10));
      await recordSwing(fd);
      setDone(
        hasCoach
          ? "Swing uploaded — your coach will see it in their inbox."
          : "Swing uploaded.",
      );
      setTitle("");
      setClub("");
      if (fileRef.current) fileRef.current.value = "";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className={bare ? "space-y-3" : "card box-dark space-y-3"}>
      {bare ? null : (
        <h2 className="font-display text-xl text-masters-800">Upload a swing</h2>
      )}
      <p className="text-sm text-slate-500">
        Video only, max 30 seconds and 25 MB. Videos are compressed on
        your device where it allows it, to save space.{" "}
        {hasCoach
          ? "Your coach gets it in their inbox and leaves feedback here."
          : "Watch it back here with the video tools — join a coach later if you want feedback on your swings."}
      </p>
      <div>
        <label className="label" htmlFor="swing-file">Video file</label>
        <input
          id="swing-file"
          ref={fileRef}
          type="file"
          accept="video/*"
          required
          className="w-full text-sm text-slate-700"
        />
      </div>
      <div>
        <label className="label" htmlFor="swing-title">Title</label>
        <input
          id="swing-title"
          className="input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. 7-iron, down-the-line"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="swing-club">Club</label>
          <input
            id="swing-club"
            className="input"
            value={club}
            onChange={(e) => setClub(e.target.value)}
            placeholder="e.g. 7-iron"
          />
        </div>
        <div>
          <label className="label" htmlFor="swing-view">View</label>
          <select id="swing-view" className="input" value={viewType} onChange={(e) => setViewType(e.target.value)}>
            <option>Face-on</option>
            <option>Down-the-line</option>
          </select>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="swing-kind">Type</label>
        <select id="swing-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="lesson">Lesson swing — filmed at a booked lesson</option>
          <option value="checkin">Check-in — sent between lessons</option>
        </select>
        {kind === "checkin" ? (
          isPaid ? (
            <p className="mt-1 text-sm text-slate-500">
              Check-ins used since the last booked lesson: {checkinsUsed} of {checkinLimit}.
              {checkinsFull
                ? ` This block is full — the next ${checkinLimit} open up after the next booked lesson.`
                : ""}
            </p>
          ) : (
            <p className="mt-1 text-sm text-slate-500">
              On the Free plan, swings are added at a booked lesson only
              — there are no between-lesson check-ins. Paid (£14.99/month)
              gives you 3 check-ins between lessons.
            </p>
          )
        ) : null}
      </div>
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {status && !error && <p className="rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-800">{status}</p>}
      {done && <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{done}</p>}
      <button type="submit" disabled={busy} className="btn-primary">
        {busy ? (
          <span className="inline-flex items-center gap-2">
            <Spinner />
            Uploading…
          </span>
        ) : (
          "Upload swing"
        )}
      </button>
    </form>
  );
}
