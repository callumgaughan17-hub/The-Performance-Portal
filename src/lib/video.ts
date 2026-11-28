import { PRICING } from "@/lib/pricing";

/** Video limits from pricing — the single source of truth.
 * Client-safe: no Supabase imports, so the upload form can use it. */
export const VIDEO_LIMITS = {
  maxSeconds: PRICING.videoStorage.maxSeconds,
  maxBytes: PRICING.videoStorage.maxBytes,
};

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null) return "—";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

/**
 * Best-effort in-browser compression (Stage 5, ported from the Muse
 * prototype): re-encodes the clip at up to 854 px wide and 1.2 Mbps
 * (WebM/VP9, falling back to VP8 / plain WebM) when the browser
 * supports it, and only returns the result when it is actually
 * smaller than the original. Returns null when compression is not
 * possible — the caller then uploads the original file, so a device
 * that cannot compress never gets a broken upload.
 *
 * Browser-only: uses canvas.captureStream + MediaRecorder. Runs in
 * real time (a 30-second clip takes up to ~30 seconds to re-encode),
 * so the upload form shows a "Compressing…" state while it runs.
 * Note: the result is WebM, which plays in current Chrome, Edge,
 * Firefox and Safari 17.1+ — including current iPhones.
 */
export async function compressVideoFile(file: File): Promise<File | null> {
  try {
    if (typeof MediaRecorder === "undefined") return null;
    if (typeof document === "undefined") return null;
    const mimeType = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find(
      (m) => MediaRecorder.isTypeSupported(m),
    );
    if (!mimeType) return null;
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("metadata"));
    });
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 854 / (video.videoWidth || 854));
    canvas.width = Math.max(2, Math.round((video.videoWidth || 854) * scale));
    canvas.height = Math.max(2, Math.round((video.videoHeight || 480) * scale));
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) {
      URL.revokeObjectURL(url);
      return null;
    }
    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 1_200_000,
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    let raf = 0;
    const draw = () => {
      ctx2d.drawImage(video, 0, 0, canvas.width, canvas.height);
      if (!video.ended) raf = requestAnimationFrame(draw);
    };
    recorder.start(250);
    await video.play();
    draw();
    await new Promise<void>((resolve) => {
      video.onended = () => resolve();
    });
    cancelAnimationFrame(raf);
    recorder.stop();
    await stopped;
    URL.revokeObjectURL(url);
    const blob = new Blob(chunks, { type: "video/webm" });
    if (blob.size === 0 || blob.size >= file.size) return null;
    const baseName = file.name.replace(/\.[^.]+$/, "") || "swing";
    return new File([blob], `${baseName}.webm`, { type: "video/webm" });
  } catch {
    return null;
  }
}
