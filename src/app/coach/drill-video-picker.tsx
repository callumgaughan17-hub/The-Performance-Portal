"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { getDrillVideoUploadUrl, setDrillVideo } from "@/app/actions-stage2";
import { VIDEO_LIMITS, compressVideoFile, formatBytes } from "@/lib/video";
import { Spinner } from "@/app/submit-button";

/**
 * Drill demo-video picker (coach only).
 *
 * Same upload shape as pupil swing uploads: the file is checked
 * (30 seconds / 25 MB) and compressed on the device where the
 * browser allows it, then uploaded straight to Supabase Storage
 * via a signed URL — no video file ever passes through the
 * Next.js server.
 *
 * Two modes:
 * - "field": inside the Add a drill form. The upload runs when a
 *   file is picked and the storage path lands in a hidden
 *   `video_path` input, so addDrill saves it with the drill.
 *   The form's submit buttons are disabled while an upload is in
 *   flight, so the drill can't be added before the video lands.
 * - "attach": on a drill card in the library. The upload runs when
 *   a file is picked and setDrillVideo attaches it straight away;
 *   the page refreshes so the drill moves into the video section.
 */
export default function DrillVideoPicker({
  mode,
  drillId,
  fieldName = "video_path",
  buttonLabel = "Attach a video",
}: {
  mode: "field" | "attach";
  drillId?: number;
  fieldName?: string;
  buttonLabel?: string;
}) {
  const router = useRouter();
  const wrapRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [attachedPath, setAttachedPath] = useState<string>("");

  // Field mode: while a video is uploading, the Add drill button
  // must not fire — the drill would save without its video. The
  // picker's own busy state is local, so toggle the enclosing
  // form's submit buttons directly and restore them on cleanup.
  useEffect(() => {
    if (mode !== "field") return;
    const form = wrapRef.current?.closest("form");
    if (!form) return;
    const buttons = Array.from(form.querySelectorAll('button[type="submit"]'));
    buttons.forEach((b) => ((b as HTMLButtonElement).disabled = busy));
    return () => {
      buttons.forEach((b) => ((b as HTMLButtonElement).disabled = false));
    };
  }, [busy, mode]);

  async function readSeconds(file: File): Promise<number | null> {
    return new Promise<number | null>((resolve) => {
      const url = URL.createObjectURL(file);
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
      v.onloadedmetadata = () => finish(Number.isFinite(v.duration) ? v.duration : null);
      v.onerror = () => finish(null);
      v.src = url;
    });
  }

  async function onPick() {
    const picked = fileRef.current?.files?.[0];
    if (!picked) return;
    setError(null);
    setDone(null);
    setStatus(null);
    setBusy(true);
    try {
      if (!picked.type.startsWith("video/")) {
        throw new Error("That file is not a video. Choose a video file (MP4 or MOV).");
      }
      if (picked.size > VIDEO_LIMITS.maxBytes) {
        throw new Error(
          `That video is ${(picked.size / (1024 * 1024)).toFixed(1)} MB — the limit is 25 MB. Trim it to 30 seconds or less and try again.`,
        );
      }
      const seconds = await readSeconds(picked);
      if (seconds != null && seconds > VIDEO_LIMITS.maxSeconds) {
        throw new Error(
          `That video is ${Math.round(seconds)} seconds — the limit is 30 seconds. Trim it and try again.`,
        );
      }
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
        setStatus("Uploading video…");
      }
      const { token, path } = await getDrillVideoUploadUrl({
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
      if (mode === "field") {
        setAttachedPath(path);
        setDone("Video ready — it will be attached when you add the drill.");
      } else {
        if (drillId == null) throw new Error("No drill selected.");
        await setDrillVideo(drillId, path);
        setDone("Video attached — the drill has moved to the video drills.");
        router.refresh();
      }
      if (fileRef.current) fileRef.current.value = "";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function clearAttached() {
    setAttachedPath("");
    setDone(null);
    setStatus(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  return (
    <div ref={wrapRef} className="space-y-2">
      <label className="label" htmlFor={`drill-video-${mode}-${drillId ?? "new"}`}>
        {mode === "field" ? "Demo video (optional)" : buttonLabel}
      </label>
      <input
        id={`drill-video-${mode}-${drillId ?? "new"}`}
        ref={fileRef}
        type="file"
        accept="video/*"
        disabled={busy}
        onChange={onPick}
        className="w-full text-sm text-slate-700"
      />
      {mode === "field" ? (
        <input type="hidden" name={fieldName} value={attachedPath} readOnly />
      ) : null}
      <p className="text-sm text-slate-500">
        Video only, max 30 seconds and 25 MB. With a video attached,
        the drill shows in the video drills; without one it stays
        with the text drills.
      </p>
      {mode === "field" && attachedPath ? (
        <p>
          <button
            type="button"
            onClick={clearAttached}
            className="text-sm font-semibold text-masters-700 underline"
          >
            Remove video
          </button>
        </p>
      ) : null}
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {status && !error && !done && (
        <p className="rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-800">
          <span className="inline-flex items-center gap-2">
            <Spinner />
            {status}
          </span>
        </p>
      )}
      {done && <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{done}</p>}
    </div>
  );
}
