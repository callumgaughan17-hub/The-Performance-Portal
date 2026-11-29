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
 *
 * Every wait in here has a deadline. Compression used to hang
 * forever when playback never started or never ended (a backgrounded
 * tab, a codec the browser would not play) — the upload button then
 * sat on "Uploading…" with no error and the file never even reached
 * Storage. Now a stalled encode gives up and returns null, so the
 * worst case is a slightly larger upload, never a stuck page.
 * Small files are skipped outright: re-encoding a 162 KB 10-second
 * clip at 1.2 Mbps would come out ~1.5 MB — bigger than the
 * original — so there is nothing to gain.
 */
const METADATA_TIMEOUT_MS = 5_000;
const PLAY_TIMEOUT_MS = 10_000;
/** Skip compression below 2 MB — the re-encode cannot beat the
 * original by enough to be worth the real-time wait. */
const SKIP_COMPRESSION_BYTES = 2 * 1024 * 1024;

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out ${what}`)), ms);
  });
  return Promise.race([p, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

export async function compressVideoFile(file: File): Promise<File | null> {
  if (typeof MediaRecorder === "undefined") return null;
  if (typeof document === "undefined") return null;
  if (file.size <= SKIP_COMPRESSION_BYTES) return null;
  const mimeType = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find(
    (m) => MediaRecorder.isTypeSupported(m),
  );
  if (!mimeType) return null;
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  let raf = 0;
  let recorder: MediaRecorder | null = null;
  const cleanup = () => {
    if (raf) cancelAnimationFrame(raf);
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        /* already stopped */
      }
    }
    video.pause();
    URL.revokeObjectURL(url);
  };
  try {
    await withTimeout(
      new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error("Could not read the video file."));
      }),
      METADATA_TIMEOUT_MS,
      "reading the video metadata",
    );
    const durationMs = Number.isFinite(video.duration) ? video.duration * 1000 : 0;
    if (durationMs > VIDEO_LIMITS.maxSeconds * 1000) return null;
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 854 / (video.videoWidth || 854));
    canvas.width = Math.max(2, Math.round((video.videoWidth || 854) * scale));
    canvas.height = Math.max(2, Math.round((video.videoHeight || 480) * scale));
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return null;
    const stream = canvas.captureStream(30);
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 1_200_000,
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    const stopped = new Promise<void>((resolve) => {
      recorder!.onstop = () => resolve();
    });
    const draw = () => {
      ctx2d.drawImage(video, 0, 0, canvas.width, canvas.height);
      if (!video.ended) raf = requestAnimationFrame(draw);
    };
    const encode = (async () => {
      recorder!.start(250);
      await withTimeout(video.play(), PLAY_TIMEOUT_MS, "starting video playback");
      draw();
      await new Promise<void>((resolve) => {
        video.onended = () => resolve();
      });
      if (raf) cancelAnimationFrame(raf);
      if (recorder!.state !== "inactive") recorder!.stop();
      await stopped;
    })();
    // Hard cap on the whole encode: a 30-second clip takes ~30 s
    // in real time, so allow twice its length plus headroom, never
    // less than 30 s. A stalled encode gives up instead of hanging.
    const encodeBudgetMs = Math.max(30_000, durationMs * 2 + 10_000);
    await withTimeout(encode, encodeBudgetMs, "compressing the video");
    const blob = new Blob(chunks, { type: "video/webm" });
    if (blob.size === 0 || blob.size >= file.size) return null;
    const baseName = file.name.replace(/\.[^.]+$/, "") || "swing";
    return new File([blob], `${baseName}.webm`, { type: "video/webm" });
  } catch {
    return null;
  } finally {
    cleanup();
  }
}
