"use client";

import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { getCoachSwingUploadUrl, recordCoachSwing } from "@/app/actions-stage2";
import { Spinner } from "@/app/submit-button";
import { VIDEO_LIMITS, compressVideoFile, formatBytes } from "@/lib/video";

/**
 * Coach adds a swing video to a pupil's profile — e.g. filmed
 * during a lesson and uploaded afterwards. Same flow and limits
 * as the pupil upload (30 seconds / 25 MB, on-device compression
 * where the browser allows it, straight to Storage via a signed
 * URL), but the swing lands on the pupil's My swings labelled
 * "From your coach", never counts against their check-in
 * allowance, and works on the Free plan. An optional note is
 * saved as the swing's feedback.
 */
export default function CoachUploadForm({
  pupilId,
  pupilName,
}: {
  pupilId: string;
  pupilName: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [club, setClub] = useState("");
  const [viewType, setViewType] = useState("Face-on");
  const [note, setNote] = useState("");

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
    setBusy(true);
    try {
      if (picked.size > VIDEO_LIMITS.maxBytes) {
        throw new Error(
          `That video is ${(picked.size / (1024 * 1024)).toFixed(1)} MB — the limit is 25 MB. Trim it to 30 seconds or less and try again.`,
        );
      }
      // Read the duration from the file's own metadata, giving up
      // after 5 s rather than hanging the form.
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
      // Compress on the device where the browser allows it —
      // best-effort, never a broken upload.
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
      const { token, path } = await getCoachSwingUploadUrl({
        pupilId,
        fileName: file.name,
        mime: file.type || "video/mp4",
        sizeBytes: file.size,
        seconds,
      });
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from("swing-videos")
        .uploadToSignedUrl(path, token, file, {
          contentType: file.type || "video/mp4",
          upsert: false,
        });
      if (uploadError) throw new Error(uploadError.message);
      const fd = new FormData();
      fd.set("pupil_id", pupilId);
      fd.set("video_path", path);
      fd.set("title", title.trim() || file.name.replace(/\.[^.]+$/, ""));
      fd.set("club", club.trim());
      fd.set("view_type", viewType);
      fd.set("note", note.trim());
      fd.set("video_mime", file.type || "video/mp4");
      fd.set("video_size_bytes", String(file.size));
      if (seconds != null) fd.set("video_seconds", String(Math.round(seconds * 10) / 10));
      await recordCoachSwing(fd);
      setDone(`Video added to ${pupilName}'s swings — they've been notified.`);
      setTitle("");
      setClub("");
      setNote("");
      if (fileRef.current) fileRef.current.value = "";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <p className="text-sm text-slate-500">
        Filmed {pupilName} in a lesson? Add the video to their profile
        here — it appears in their My swings as from you, and never
        counts against their check-in allowance. Video only, max 30
        seconds and 25 MB.
      </p>
      <div>
        <label className="label" htmlFor="coach-swing-file">Video file</label>
        <input
          id="coach-swing-file"
          ref={fileRef}
          type="file"
          accept="video/*"
          required
          className="w-full text-sm text-slate-700"
        />
      </div>
      <div>
        <label className="label" htmlFor="coach-swing-title">Title</label>
        <input
          id="coach-swing-title"
          className="input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. 7-iron, down-the-line — lesson 11 Dec"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="coach-swing-club">Club</label>
          <input
            id="coach-swing-club"
            className="input"
            value={club}
            onChange={(e) => setClub(e.target.value)}
            placeholder="e.g. 7-iron"
          />
        </div>
        <div>
          <label className="label" htmlFor="coach-swing-view">View</label>
          <select id="coach-swing-view" className="input" value={viewType} onChange={(e) => setViewType(e.target.value)}>
            <option>Face-on</option>
            <option>Down-the-line</option>
          </select>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="coach-swing-note">Note for {pupilName} (optional)</label>
        <textarea
          id="coach-swing-note"
          className="input"
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="What to look at in this swing — saved as the feedback on it. Leave blank to add feedback later."
        />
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
          `Add video to ${pupilName}'s swings`
        )}
      </button>
    </form>
  );
}
